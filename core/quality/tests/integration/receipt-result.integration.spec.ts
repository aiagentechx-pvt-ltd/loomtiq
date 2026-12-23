import { eq } from 'drizzle-orm';
import { qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, defineAppendOnlyTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import { executeCommand, stampInsert } from '@loomtiq/write';
import { readRequest } from '../../application/read-request';
import { recordReceiptResultCommand } from '../../application/record-receipt-result';
import type { QualityReader } from '../../application/read-worklist';
import { receiptResult } from '../../infra/result-schema';
import { auditedEntityIds, auditedFields, clerk, refusalBody } from './capture-fixtures';
import { decideWith, decisionBodyAt, storedDispositions } from './decide-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  ports,
  requestBody,
  stampFor,
} from './request-fixtures';

const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-RCV1' };

function receiptResultRow(tenant: SeededTenant, sourceId: string) {
  return {
    ...stampInsert(stampFor(tenant)),
    branchId: tenant.branches[0]?.id ?? '',
    sourceModule: RECEIPT.module,
    sourceType: RECEIPT.type,
    sourceId,
    verdict: 'fail',
    reasonCode: 'quality_fail',
    recordedByName: 'Inspector A',
  };
}

async function seedReceiptResult(tx: AppDatabase, tenant: SeededTenant, sourceId: string) {
  const branchId = tenant.branches[0]?.id;
  if (!branchId) {
    throw new Error('the fixture needs a branch');
  }
  const [row] = await tx
    .insert(receiptResult)
    .values({ ...receiptResultRow(tenant, sourceId), branchId })
    .returning({ id: receiptResult.id });
  if (!row) {
    throw new Error('the receipt result was not stored');
  }
  return row.id;
}

defineAppendOnlyTenantIsolation({
  name: 'QUA-RCV1 TC7 quality.receipt_result',
  schema: 'quality',
  table: 'receipt_result',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => seedReceiptResult(tx, tenant, 'GR-ISO-1'),
  readById: async (tx, id) =>
    (await tx.select().from(receiptResult).where(eq(receiptResult.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(receiptResult).set({ verdict: 'pass' }).where(eq(receiptResult.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await seedReceiptResult(tx, victim, 'GR-ISO-2');
  },
});

describe('receipt result', () => {
  const status = fakeStatusPort();
  const decisionBody = decisionBodyAt(1);

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
    status.calls.length = 0;
  });

  function reader(): QualityReader {
    const user = clerk();
    return {
      db: database.app,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      resolver: database.resolver,
      branchId: branchOf(home(), 0).id,
      ports,
    };
  }

  async function goodsReceiptRequest(lineId: string) {
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId: uuidv7(),
        sourceDocument: { ...RECEIPT, lineId },
      }),
    );
    return created.requestId;
  }

  async function twoRequestsOfOneReceipt() {
    const first = await goodsReceiptRequest('L-1');
    const second = await goodsReceiptRequest('L-2');
    return { first, second };
  }

  function receiptBody(overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      receipt: RECEIPT,
      verdict: 'fail',
      reasonCode: 'quality_fail',
      ...overrides,
    };
  }

  async function record(body: unknown) {
    return executeCommand(
      await callerOf(clerk()),
      recordReceiptResultCommand({ branchId: branchOf(home(), 0).id }),
      body,
    );
  }

  function storedReceiptResults() {
    return asUser(database, clerk(), (tx) => tx.select().from(receiptResult));
  }

  it('QUA-RCV1 TC1 records a failed receipt over two requests as one row and one audit', async () => {
    await twoRequestsOfOneReceipt();
    const { data: recorded } = await record(receiptBody());
    const stored = await storedReceiptResults();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: recorded.receiptResultId,
      sourceId: RECEIPT.id,
      verdict: 'fail',
      reasonCode: 'quality_fail',
    });
    expect(await auditedEntityIds('receipt_result')).toEqual([recorded.receiptResultId]);
    expect(await auditedFields('receipt_result', recorded.receiptResultId)).toMatchObject({
      verdict: 'fail',
      source_id: RECEIPT.id,
    });
  });

  it('QUA-RCV1 TC2 refuses a release of a failed receipt and allows a reject', async () => {
    const { first, second } = await twoRequestsOfOneReceipt();
    await record(receiptBody());
    const refusal = await refusalBody(decideWith(status, decisionBody(first)));
    expect(refusal).toMatchObject({
      code: qualityDecisionErrors.receiptResultFailed.code,
      fields: [{ field: 'action' }],
    });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(first)).toEqual([]);
    await decideWith(status, decisionBody(second, { action: 'reject', reason: 'Receipt failed' }));
    expect(await storedDispositions(second)).toHaveLength(1);
  });

  it('QUA-RCV1 TC3 refuses a fail after one request of the receipt was released', async () => {
    const { first } = await twoRequestsOfOneReceipt();
    await decideWith(status, decisionBody(first));
    const refusal = await refusalBody(record(receiptBody()));
    expect(refusal).toMatchObject({ code: qualityDecisionErrors.receiptAlreadyReleased.code });
    expect(await storedReceiptResults()).toEqual([]);
  });

  it('QUA-RCV1 TC4 refuses a second record of the same receipt', async () => {
    await twoRequestsOfOneReceipt();
    await record(receiptBody());
    const refusal = await refusalBody(record(receiptBody({ commandId: uuidv7() })));
    expect(refusal).toMatchObject({ code: qualityDecisionErrors.receiptResultExists.code });
    expect(await storedReceiptResults()).toHaveLength(1);
  });

  it('QUA-RCV1 TC5 lets only one of a release and a receipt failure succeed', async () => {
    const { first } = await twoRequestsOfOneReceipt();
    const [decision, receipt] = await Promise.allSettled([
      decideWith(status, decisionBody(first)),
      record(receiptBody()),
    ]);
    const released = decision.status === 'fulfilled';
    expect(receipt.status === 'fulfilled').toBe(!released);
    const loser = released ? receipt : decision;
    const loserCode = released
      ? qualityDecisionErrors.receiptAlreadyReleased.code
      : qualityDecisionErrors.receiptResultFailed.code;
    const refusal = await refusalBody(
      loser.status === 'rejected' ? Promise.reject(loser.reason) : Promise.resolve(),
    );
    expect(refusal).toMatchObject({ code: loserCode });
    expect((await storedReceiptResults()).length).toBe(released ? 0 : 1);
    expect((await storedDispositions(first)).length).toBe(released ? 1 : 0);
  });

  it('QUA-RCV1 TC6 replays the same command id and refuses a different payload', async () => {
    await twoRequestsOfOneReceipt();
    const body = receiptBody();
    const first = await record(body);
    const replay = await record(body);
    expect(replay.data).toEqual(first.data);
    expect(await storedReceiptResults()).toHaveLength(1);
    await expect(record({ ...body, verdict: 'pass', reasonCode: null })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('QUA-RCV1 TC8 leaves a manual request able to release after a receipt fails', async () => {
    await twoRequestsOfOneReceipt();
    await record(receiptBody());
    const { data: manual } = await create(
      clerk(),
      requestBody({
        source: 'manual',
        sourceDocument: null,
        stockKeyId: uuidv7(),
      }),
    );
    await decideWith(status, decisionBody(manual.requestId));
    expect(await storedDispositions(manual.requestId)).toHaveLength(1);
    const row = await readRequest(reader(), manual.requestId);
    expect(row.receiptResult).toBeNull();
  });

  it('QUA-RCV1 TC9 shows the receipt result on the request read', async () => {
    const { first } = await twoRequestsOfOneReceipt();
    expect((await readRequest(reader(), first)).receiptResult).toBeNull();
    await record(receiptBody({ note: 'Shade off' }));
    const row = await readRequest(reader(), first);
    expect(row.receiptResult).toMatchObject({
      verdict: 'fail',
      reasonCode: 'quality_fail',
      recordedBy: clerk().email,
    });
    expect(row.receiptResult?.recordedAt).toEqual(expect.any(String));
  });

  it('QUA-RCV1 refuses a receipt that no request of this branch names', async () => {
    const refusal = await refusalBody(
      record(receiptBody({ receipt: { ...RECEIPT, id: 'GR-MISSING' } })),
    );
    expect(refusal).toMatchObject({ code: qualityDecisionErrors.receiptNotFound.code });
  });
});
