import { eq } from 'drizzle-orm';
import { documentNumberErrors, gatePassCode, gatePassErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { issueGatePassCommand } from '../../index';
import { gatePass } from '../../infra/gate-pass-schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  readAs,
} from './command-fixture';
import { insertExpectedReceipt, insertPass } from './purchasing-fixtures';

const directory = new Directory();

async function createGatePassSeries(): Promise<void> {
  const at = home();
  await asUser(database, at.user, (tx) =>
    saveSeries(tx, {
      tenantId: at.tenant.id,
      actorId: at.user.id,
      companyId: at.company.id,
      documentType: 'gate_pass',
      template: 'GP-{seq:5}',
    }),
  );
}

function receiptWithStatus(status: 'draft' | 'submitted' | 'voided' | 'received'): Promise<string> {
  const at = home();
  return readAs(at.user, (tx) =>
    insertExpectedReceipt(tx, { tenant: at.tenant, branchId: at.branch.id }, { status }),
  );
}

function issueBody(expectedReceiptId: string, overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    expectedReceiptId,
    vehicleRef: 'VEH-0001',
    driverName: 'Sample Driver',
    sealRef: 'SEAL-001',
    ...overrides,
  };
}

async function issue(body: object, granted: readonly string[] = ALL_KEYS) {
  const at = home();
  return executeCommand(
    await callerWith(at.user, granted),
    issueGatePassCommand(optionsFor(at, directory, { granted })),
    body,
  );
}

function storedPasses() {
  return readAs(home().user, (tx) => tx.select().from(gatePass));
}

describe('purchasing gate pass issue', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    await createGatePassSeries();
  });

  it('RCV-T08 TC1 issues a numbered pass with an unguessable code, the issuer and an audit row', async () => {
    const expectedReceiptId = await receiptWithStatus('submitted');
    const issued = await issue(issueBody(expectedReceiptId));
    expect(issued.data.number).toBe('GP-00001');
    expect(gatePassCode.safeParse(issued.data.passCode).success).toBe(true);
    const [row] = await storedPasses();
    expect(row).toMatchObject({
      id: issued.data.gatePassId,
      expectedReceiptId,
      number: 'GP-00001',
      passCode: issued.data.passCode,
      vehicleRef: 'VEH-0001',
      driverName: 'Sample Driver',
      sealRef: 'SEAL-001',
      issuedByKind: 'buyer',
      issuedById: home().user.id,
      issuedByName: home().user.email,
    });
    expect(await auditedValues(home().user, issued.data.gatePassId, 'issued_by_kind')).toEqual([
      'buyer',
    ]);
    expect(await auditedValues(home().user, issued.data.gatePassId, 'number')).toEqual([
      'GP-00001',
    ]);
  });

  it('RCV-T08 TC2 refuses a second pass for the same expected receipt, and keeps one pass when two race', async () => {
    const issuedOnce = await receiptWithStatus('submitted');
    await issue(issueBody(issuedOnce));
    await expect(issue(issueBody(issuedOnce))).rejects.toMatchObject({
      refusalCode: gatePassErrors.gatePassAlreadyIssued.code,
    });
    expect(await storedPasses()).toHaveLength(1);

    const racing = await receiptWithStatus('submitted');
    const outcomes = await Promise.allSettled([issue(issueBody(racing)), issue(issueBody(racing))]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toMatchObject({
      refusalCode: gatePassErrors.gatePassAlreadyIssued.code,
    });
    const forRacing = (await storedPasses()).filter((pass) => pass.expectedReceiptId === racing);
    expect(forRacing).toHaveLength(1);
  });

  it('#370 TC3 refuses a gate pass whose number another pass holds, and stores none', async () => {
    const at = home();
    await readAs(at.user, (tx) =>
      insertPass(tx, { tenant: at.tenant, branchId: at.branch.id }, { number: 'GP-00001' }),
    );
    await expect(issue(issueBody(await receiptWithStatus('submitted')))).rejects.toMatchObject({
      refusalCode: documentNumberErrors.numberTaken.code,
      fields: [{ field: 'number', message: expect.stringContaining('gate_pass GP-00001') }],
    });
    expect(await storedPasses()).toHaveLength(1);
  });

  it('RCV-T08 TC3 refuses a draft, voided or received expected receipt', async () => {
    for (const status of ['draft', 'voided', 'received'] as const) {
      const expectedReceiptId = await receiptWithStatus(status);
      await expect(issue(issueBody(expectedReceiptId))).rejects.toMatchObject({
        refusalCode: gatePassErrors.expectedReceiptNotSubmitted.code,
      });
    }
    expect(await storedPasses()).toHaveLength(0);
  });

  it('RCV-T08 TC4 returns the stored result with the same code when the same command arrives twice', async () => {
    const expectedReceiptId = await receiptWithStatus('submitted');
    const body = issueBody(expectedReceiptId);
    const first = await issue(body);
    const again = await issue(body);
    expect(again.data).toEqual(first.data);
    expect(await storedPasses()).toHaveLength(1);
    await expect(issue({ ...body, driverName: 'Another Driver' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(await storedPasses()).toHaveLength(1);
  });

  it('RCV-T08 TC5 refuses a caller without the issue key and a caller whose scope omits the branch', async () => {
    const expectedReceiptId = await receiptWithStatus('submitted');
    await expect(
      issue(issueBody(expectedReceiptId), ['purchasing.expected-receipt.view']),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const at = home();
    const elsewhere = at.tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }
    await expect(
      executeCommand(
        await callerWith(elsewhere),
        issueGatePassCommand(optionsFor(at, directory)),
        issueBody(expectedReceiptId),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedPasses()).toHaveLength(0);
  });

  it('RCV-T08 TC6 refuses with series_not_found and stores nothing when the tenant has no gate pass series', async () => {
    await database.reset();
    await createSeries(home());
    const expectedReceiptId = await receiptWithStatus('submitted');
    const before = await leftBehind(home().user);
    await expect(issue(issueBody(expectedReceiptId))).rejects.toMatchObject({
      code: 'series_not_found',
    });
    expect(await storedPasses()).toHaveLength(0);
    expect(await leftBehind(home().user)).toEqual(before);
    expect(
      await readAs(home().user, (tx) =>
        tx.select().from(gatePass).where(eq(gatePass.expectedReceiptId, expectedReceiptId)),
      ),
    ).toHaveLength(0);
  });
});
