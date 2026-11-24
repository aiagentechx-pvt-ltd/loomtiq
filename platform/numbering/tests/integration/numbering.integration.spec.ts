import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { numberSeries } from '../../infra/schema';
import { allocate, allocateBlock, saveSeries, seedFromImported, type SeriesKey } from '../../src';

const database = useTestDatabase();

const tenantA = uuidv7();
const tenantB = uuidv7();
const companyA = uuidv7();
const companyA2 = uuidv7();
const branchMain = uuidv7();
const branchNorth = uuidv7();
const actor = uuidv7();
const fy27 = { label: 'FY27', endYear: 2027 };

function auth(tenantId: string): VerifiedAuthContext {
  return { tenantId, userId: actor, assignment: { level: 'corporate' } };
}

function scope(...companyIds: string[]): ScopeResolver {
  return { resolve: () => Promise.resolve({ branchIds: [], companyIds }) };
}

function inTenant<T>(
  run: Parameters<typeof withScopedTransaction<T>>[3],
  tenantId = tenantA,
  companyIds = [companyA],
): Promise<T> {
  return withScopedTransaction(database.app, auth(tenantId), scope(...companyIds), run);
}

const invoiceKey: SeriesKey = {
  companyId: companyA,
  branchId: branchMain,
  documentType: 'sales_order',
  fiscalYear: fy27,
};

function save(overrides: Partial<Parameters<typeof saveSeries>[1]> = {}) {
  return inTenant((tx) =>
    saveSeries(tx, {
      tenantId: tenantA,
      actorId: actor,
      ...invoiceKey,
      prefix: 'SO',
      template: '{prefix}{fy:yy}/{branch}/{seq}',
      ...overrides,
    }),
  );
}

describe('number series', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('gives 50 concurrent allocations 50 consecutive numbers', async () => {
    await save();
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        inTenant((tx) => allocate(tx, invoiceKey, { branchCode: '1002' })),
      ),
    );
    const sequences = results.map((result) => result.sequence).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
    expect(new Set(results.map((result) => result.number)).size).toBe(50);
    expect(results.map((result) => result.number)).toContain('SO27/1002/1');
    const [row] = await inTenant((tx) => tx.select().from(numberSeries));
    expect(row?.nextValue).toBe(51);
  });

  it('leaves no gap when the transaction rolls back', async () => {
    await save();
    await expect(
      inTenant(async (tx) => {
        await allocate(tx, invoiceKey, { branchCode: '1002' });
        await allocate(tx, invoiceKey, { branchCode: '1002' });
        throw new Error('posting failed');
      }),
    ).rejects.toThrow('posting failed');
    const next = await inTenant((tx) => allocate(tx, invoiceKey, { branchCode: '1002' }));
    expect(next).toEqual({ sequence: 1, number: 'SO27/1002/1' });
  });

  it('allocates a block of consecutive numbers', async () => {
    await save({ template: '{prefix}{seq:4}' });
    const block = await inTenant((tx) => allocateBlock(tx, invoiceKey, {}, 5));
    expect(block.map((entry) => entry.number)).toEqual([
      'SO0001',
      'SO0002',
      'SO0003',
      'SO0004',
      'SO0005',
    ]);
    expect((await inTenant((tx) => allocate(tx, invoiceKey))).number).toBe('SO0006');
    await expect(inTenant((tx) => allocateBlock(tx, invoiceKey, {}, 0))).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('keeps series apart by branch, document type and fiscal year', async () => {
    await save();
    await save({ branchId: branchNorth });
    await save({ branchId: null, documentType: 'sales_order' });
    await save({ fiscalYear: { label: 'FY28', endYear: 2028 } });
    const next = (key: SeriesKey) =>
      inTenant((tx) => allocate(tx, key, { branchCode: 'B' })).then((entry) => entry.number);

    expect(await next(invoiceKey)).toBe('SO27/B/1');
    expect(await next(invoiceKey)).toBe('SO27/B/2');
    expect(await next({ ...invoiceKey, branchId: branchNorth })).toBe('SO27/B/1');
    expect(await next({ ...invoiceKey, fiscalYear: { label: 'FY28', endYear: 2028 } })).toBe(
      'SO28/B/1',
    );
    expect(await next({ ...invoiceKey, branchId: null })).toBe('SO27/B/1');
    await expect(next({ ...invoiceKey, documentType: 'purchase_order' })).rejects.toMatchObject({
      code: 'series_not_found',
    });
  });

  it('numbers master codes with no fiscal year', async () => {
    const itemKey: SeriesKey = { companyId: companyA, documentType: 'item' };
    await save({
      ...itemKey,
      branchId: null,
      fiscalYear: null,
      prefix: 'ITM',
      template: '{prefix}{seq:6}',
    });
    expect((await inTenant((tx) => allocate(tx, itemKey))).number).toBe('ITM000001');
    expect((await inTenant((tx) => allocate(tx, itemKey))).number).toBe('ITM000002');
    await expect(
      save({ ...itemKey, branchId: null, fiscalYear: null, template: '{fy:yy}{seq}' }),
    ).rejects.toMatchObject({ code: 'invalid_template' });
  });

  it('starts after the highest imported value and never moves back', async () => {
    const itemKey: SeriesKey = { companyId: companyA, documentType: 'warehouse' };
    await save({ ...itemKey, branchId: null, fiscalYear: null, template: 'G{seq:3}' });
    expect(await inTenant((tx) => seedFromImported(tx, itemKey, 41))).toBe(42);
    expect((await inTenant((tx) => allocate(tx, itemKey))).number).toBe('G042');
    expect(await inTenant((tx) => seedFromImported(tx, itemKey, 10))).toBe(43);
    await expect(inTenant((tx) => seedFromImported(tx, itemKey, -1))).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('keeps the counter when the template is saved again', async () => {
    await save();
    await inTenant((tx) => allocateBlock(tx, invoiceKey, { branchCode: 'B' }, 3));
    await save({ template: '{prefix}-{seq}', prefix: 'SALE' });
    expect((await inTenant((tx) => allocate(tx, invoiceKey))).number).toBe('SALE-4');
  });

  it('refuses a number longer than the limit and gives the sequence back', async () => {
    await save({ template: '{prefix}{seq:6}', prefix: 'SALES-', maxLength: 12 });
    await expect(
      save({ template: '{prefix}{seq:6}', prefix: 'SALES-', maxLength: 11 }),
    ).rejects.toMatchObject({
      code: 'number_too_long',
    });
    await inTenant((tx) => seedFromImported(tx, invoiceKey, 999_999));
    // Sequence 1,000,000 needs 7 digits, so 13 characters. The caller catches it and goes on.
    const result = await inTenant(async (tx) => {
      const failed = await allocate(tx, invoiceKey).catch((error: unknown) => error);
      await seedFromImported(tx, invoiceKey, 0);
      return failed;
    });
    expect(result).toMatchObject({ code: 'number_too_long' });
    const [row] = await inTenant((tx) => tx.select().from(numberSeries));
    expect(row?.nextValue).toBe(1_000_000);
  });

  it('keeps tenants and companies apart', async () => {
    await save();
    await expect(
      inTenant((tx) => allocate(tx, invoiceKey, { branchCode: 'B' }), tenantB, [companyA]),
    ).rejects.toMatchObject({ code: 'series_not_found' });
    await expect(
      inTenant((tx) => allocate(tx, invoiceKey, { branchCode: 'B' }), tenantA, [companyA2]),
    ).rejects.toMatchObject({ code: 'series_not_found' });
    expect(await inTenant((tx) => tx.select().from(numberSeries), tenantB, [companyA])).toEqual([]);
    expect(await database.app.select().from(numberSeries)).toEqual([]);
    // The same key in another tenant is its own series.
    await inTenant(
      (tx) =>
        saveSeries(tx, {
          tenantId: tenantB,
          actorId: actor,
          ...invoiceKey,
          template: '{seq}',
        }),
      tenantB,
      [companyA],
    );
    expect((await inTenant((tx) => allocate(tx, invoiceKey), tenantB, [companyA])).number).toBe(
      '1',
    );
    expect((await inTenant((tx) => allocate(tx, invoiceKey, { branchCode: 'B' }))).sequence).toBe(
      1,
    );
  });
});
