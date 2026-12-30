import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '@loomtiq/db';
import { asUser, type SeededTenant } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { listGatePasses } from '../../index';
import type { GatePassPage } from '../../infra/gate-pass-queries';
import { database, Directory, home } from './command-fixture';
import { insertExpectedReceipt, insertPass, writerAt } from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const supplierId = directory.add('Meridian Fabrics');
const NOON = Date.parse('2026-12-29T12:00:00.000Z');
const MILLIS_PER_MINUTE = 60_000;
const minutesAfterNoon = (minutes: number) => new Date(NOON + minutes * MILLIS_PER_MINUTE);

let sequence = 0;

/** A pass of a submitted expected receipt, issued so many minutes after noon. */
async function storePass(
  minutes: number,
  {
    tenant = home().tenant,
    branchIndex = 0,
    pass = {},
    receipt = {},
  }: {
    tenant?: SeededTenant;
    branchIndex?: 0 | 1;
    pass?: Parameters<typeof insertPass>[2];
    receipt?: Parameters<typeof insertExpectedReceipt>[2];
  } = {},
): Promise<string> {
  sequence += 1;
  const number = `GP-${String(sequence).padStart(5, '0')}`;
  const writer = writerAt(tenant, branchIndex);
  return asUser(database, tenant.users.corporate, async (tx) => {
    const expectedReceiptId = await insertExpectedReceipt(tx, writer, {
      supplierId,
      number: `ER-${number}`,
      ...receipt,
    });
    return insertPass(tx, writer, {
      expectedReceiptId,
      number,
      passCode: `gp-${randomUUID()}`,
      issuedAt: minutesAfterNoon(minutes),
      ...pass,
    });
  });
}

function otherTenant(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

const firstBranchId = () => writerAt(home().tenant, 0).branchId;

function passesFrom(db: AppDatabase, page: Partial<GatePassPage> = {}) {
  const { tenantId, id: userId, assignment } = home().user;
  return withScopedTransaction(db, { tenantId, userId, assignment }, database.resolver, (tx) =>
    listGatePasses(
      tx,
      { lookupSuppliers: directory.lookup },
      { branchId: firstBranchId(), limit: 50, ...page },
    ),
  );
}

const idsOf = (passes: Awaited<ReturnType<typeof passesFrom>>) =>
  passes.map((pass) => pass.gatePassId);

describe('the inbound passes of a branch', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1808 TC1 lists passes before an instant', async () => {
    const first = await storePass(1);
    const second = await storePass(2);
    const tied = await storePass(3);
    const newest = await storePass(3);
    const after = { issuedAt: minutesAfterNoon(3), gatePassId: newest };

    expect(idsOf(await passesFrom(database.app))).toEqual([newest, tied, second, first]);
    expect(idsOf(await passesFrom(database.app, { after }))).toEqual([tied, second, first]);
    expect(idsOf(await passesFrom(database.app, { after, limit: 2 }))).toEqual([tied, second]);
  });

  it('#1808 TC1 shows the supplier, the expected receipt and a voided one as cancelled', async () => {
    const gatePassId = await storePass(1, {
      pass: { number: 'GP-00100', sealRef: 'SL-1' },
      receipt: { number: 'ER-00100', supplierDocumentRef: 'PL-77134', status: 'voided' },
    });

    expect(await passesFrom(database.app)).toEqual([
      {
        gatePassId,
        number: 'GP-00100',
        vehicleRef: 'VEH-0001',
        driverName: 'Sample Driver',
        sealRef: 'SL-1',
        partyName: 'Meridian Fabrics',
        document: { id: expect.any(String), number: 'ER-00100' },
        paperRef: 'PL-77134',
        issuedAt: minutesAfterNoon(1),
        isCancelled: true,
      },
    ]);
  });

  it.each([
    { name: 'pass number', search: 'gp-00901' },
    { name: 'vehicle', search: 'k_4%' },
    { name: 'expected receipt', search: 'ER-9' },
    { name: 'supplier document', search: '77134' },
  ])('#1808 TC1 finds a pass by a part of its $name', async ({ search }) => {
    const wanted = await storePass(1, {
      pass: { number: 'GP-00901', vehicleRef: 'TRK_4%1' },
      receipt: { number: 'ER-9', supplierDocumentRef: 'PL-77134' },
    });
    await storePass(2, { pass: { vehicleRef: 'TRKX4471' } });

    expect(idsOf(await passesFrom(database.app, { search }))).toEqual([wanted]);
  });

  it('#1808 TC2 keeps to the branch', async () => {
    const own = await storePass(1);
    await storePass(2, { branchIndex: 1 });
    await storePass(3, { tenant: otherTenant() });

    expect(idsOf(await passesFrom(database.app))).toEqual([own]);
    const foreignBranchId = writerAt(otherTenant(), 0).branchId;
    expect(await passesFrom(database.app, { branchId: foreignBranchId })).toEqual([]);
  });

  it('#1808 TC3 reads with one statement', async () => {
    for (let minutes = 0; minutes < 50; minutes += 1) {
      await storePass(minutes);
    }

    const selects = await selectsRunBy(async (db) => {
      expect(await passesFrom(db)).toHaveLength(50);
    });

    expect(selects).toBe(1);
  });
});
