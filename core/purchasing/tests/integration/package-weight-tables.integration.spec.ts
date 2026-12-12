import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type SeededTenant,
} from '@loomtiq/testing';
import { goodsReceiptPackageWeight } from '../../infra/declared-package-schema';
import {
  insertDeclaredPackage,
  insertDocumentChain,
  writerAt,
  type Writer,
} from './purchasing-fixtures';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the weighing specs need a seeded tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

interface WeighedPackage {
  goodsReceiptId: string;
  expectedReceiptUnitId: string;
}

/** A draft receipt and one declared package at the writer's branch. */
async function insertWeighedPackage(tx: AppDatabase, writer: Writer): Promise<WeighedPackage> {
  const chain = await insertDocumentChain(tx, writer);
  const expectedReceiptUnitId = await insertDeclaredPackage(tx, writer, {
    expectedReceiptId: chain.expectedReceiptId,
    expectedReceiptLineId: chain.expectedLineId,
    typeKey: 'unit_a',
    label: 'PKG-000001',
  });
  return { goodsReceiptId: chain.receiptId, expectedReceiptUnitId };
}

async function insertWeighing(
  tx: AppDatabase,
  writer: Writer,
  weighing: Partial<typeof goodsReceiptPackageWeight.$inferInsert> & WeighedPackage,
): Promise<string> {
  const id = uuidv7();
  const actor = writer.tenant.users.corporate.id;
  await tx.insert(goodsReceiptPackageWeight).values({
    tenantId: writer.tenant.id,
    branchId: writer.branchId,
    createdBy: actor,
    updatedBy: actor,
    id,
    grossWeightValue: '12.5',
    grossWeightUnit: 'KGM',
    declaredGrossWeightValue: '12.4',
    declaredGrossWeightUnit: 'KGM',
    overPercent: '2',
    underPercent: '2',
    result: 'within',
    weighedAt: new Date(),
    weighedById: actor,
    weighedByName: 'Sample Clerk',
    ...weighing,
  });
  return id;
}

async function insertOwnWeighing(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const writer = writerAt(tenant, 0);
  return insertWeighing(tx, writer, await insertWeighedPackage(tx, writer));
}

const weighingSubject: AppendOnlyTenantIsolationSubject = {
  name: 'purchasing.goods_receipt_package_weight',
  schema: 'purchasing',
  table: 'goods_receipt_package_weight',
  ownership: 'branch',
  insertOwn: insertOwnWeighing,
  readById: async (tx, id) =>
    (
      await tx.select().from(goodsReceiptPackageWeight).where(eq(goodsReceiptPackageWeight.id, id))
    )[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(goodsReceiptPackageWeight)
      .set({ weighedByName: 'Someone Else' })
      .where(eq(goodsReceiptPackageWeight.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertOwnWeighing(tx, victim);
  },
};

// RCV-T03 TC3: two-tenant isolation, and the app role cannot update a row.
defineAppendOnlyTenantIsolation(weighingSubject);

describe('package weighings', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('RCV-T03 TC1 reads a weighing back with exact decimals', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const weighingId = await inTenant(tenant, async (tx) =>
      insertWeighing(tx, writer, {
        ...(await insertWeighedPackage(tx, writer)),
        grossWeightValue: '12.345',
        declaredGrossWeightValue: '12.1',
        overPercent: '2.5',
        underPercent: '1',
      }),
    );
    const [row] = await inTenant(tenant, (tx) =>
      tx
        .select()
        .from(goodsReceiptPackageWeight)
        .where(eq(goodsReceiptPackageWeight.id, weighingId)),
    );
    expect(row).toMatchObject({
      grossWeightValue: '12.345000',
      grossWeightUnit: 'KGM',
      declaredGrossWeightValue: '12.100000',
      declaredGrossWeightUnit: 'KGM',
      overPercent: '2.500000',
      underPercent: '1.000000',
      result: 'within',
      reasonCode: null,
    });
  });

  it('RCV-T03 TC1 stores a weighing of a package that declares no weight as not checked', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const weighingId = await inTenant(tenant, async (tx) =>
      insertWeighing(tx, writer, {
        ...(await insertWeighedPackage(tx, writer)),
        declaredGrossWeightValue: null,
        declaredGrossWeightUnit: null,
        overPercent: null,
        underPercent: null,
        result: 'not_checked',
      }),
    );
    const [row] = await inTenant(tenant, (tx) =>
      tx
        .select()
        .from(goodsReceiptPackageWeight)
        .where(eq(goodsReceiptPackageWeight.id, weighingId)),
    );
    expect(row).toMatchObject({ result: 'not_checked', overPercent: null });
  });

  it('RCV-T03 TC2 refuses a reason on a weight within tolerance, and keeps one for a weight beyond it', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    const add = (overrides: Partial<typeof goodsReceiptPackageWeight.$inferInsert>) =>
      inTenant(tenant, (tx) => insertWeighing(tx, writer, { ...parents, ...overrides }));
    await expectPostgres('23514', () => add({ result: 'within', reasonCode: 'moisture' }));
    await expectPostgres('23514', () => add({ result: 'over', reasonCode: '' }));
    await expectPostgres('23514', () => add({ result: 'over', reasonCode: 'r'.repeat(41) }));
    await add({ result: 'over', reasonCode: 'moisture' });
    await add({ result: 'under', reasonCode: null });
  });

  it('RCV-T03 TC2 refuses a declared unit that differs from the measured unit', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) =>
        insertWeighing(tx, writer, {
          ...parents,
          grossWeightUnit: 'GRM',
          declaredGrossWeightUnit: 'KGM',
        }),
      ),
    );
  });

  it('RCV-T03 TC2 refuses a half-set declared weight or tolerance', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    const add = (overrides: Partial<typeof goodsReceiptPackageWeight.$inferInsert>) =>
      inTenant(tenant, (tx) => insertWeighing(tx, writer, { ...parents, ...overrides }));
    await expectPostgres('23514', () => add({ declaredGrossWeightUnit: null }));
    await expectPostgres('23514', () => add({ declaredGrossWeightValue: null }));
    await expectPostgres('23514', () => add({ underPercent: null }));
    await expectPostgres('23514', () => add({ overPercent: null }));
  });

  it('RCV-T03 TC2 refuses a result over with no tolerance, and not_checked with one', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    const add = (overrides: Partial<typeof goodsReceiptPackageWeight.$inferInsert>) =>
      inTenant(tenant, (tx) => insertWeighing(tx, writer, { ...parents, ...overrides }));
    await expectPostgres('23514', () =>
      add({ result: 'over', overPercent: null, underPercent: null }),
    );
    await expectPostgres('23514', () =>
      add({
        result: 'over',
        declaredGrossWeightValue: null,
        declaredGrossWeightUnit: null,
      }),
    );
    await expectPostgres('23514', () => add({ result: 'not_checked' }));
    await expectPostgres('23514', () =>
      add({ result: 'within', overPercent: null, underPercent: null }),
    );
  });

  it('RCV-T03 TC2 refuses a weight of zero, a bad unit code and a negative percent', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    const add = (overrides: Partial<typeof goodsReceiptPackageWeight.$inferInsert>) =>
      inTenant(tenant, (tx) => insertWeighing(tx, writer, { ...parents, ...overrides }));
    await expectPostgres('23514', () => add({ grossWeightValue: '0' }));
    await expectPostgres('23514', () => add({ grossWeightUnit: ' ' }));
    await expectPostgres('23514', () => add({ overPercent: '-1' }));
    await expectPostgres('23514', () => add({ underPercent: '-0.5' }));
  });

  it('RCV-T03 TC3 refuses to delete a weighing', async () => {
    const tenant = homeTenant();
    const weighingId = await inTenant(tenant, (tx) => insertOwnWeighing(tx, tenant));
    await expectPostgres('42501', () =>
      inTenant(tenant, (tx) =>
        tx.delete(goodsReceiptPackageWeight).where(eq(goodsReceiptPackageWeight.id, weighingId)),
      ),
    );
  });

  it('RCV-T03 TC1 keeps every weighing of one package as its own row', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const parents = await inTenant(tenant, (tx) => insertWeighedPackage(tx, writer));
    await inTenant(tenant, async (tx) => {
      await insertWeighing(tx, writer, parents);
      await insertWeighing(tx, writer, { ...parents, grossWeightValue: '12.6' });
    });
    const rows = await inTenant(tenant, (tx) =>
      tx
        .select()
        .from(goodsReceiptPackageWeight)
        .where(eq(goodsReceiptPackageWeight.goodsReceiptId, parents.goodsReceiptId)),
    );
    expect(rows).toHaveLength(2);
  });
});
