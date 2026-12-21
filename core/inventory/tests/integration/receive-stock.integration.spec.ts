import { eq } from 'drizzle-orm';
import { trackingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { receiveStockCommand } from '../../index';
import {
  balance,
  itemVariantCopy,
  location,
  movement,
  movementLine,
  stockKey,
  trackingPolicy,
} from '../../infra/schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

async function setInspectionRequired(itemId: string, required: boolean) {
  await asUser(database, clerk(), (tx) =>
    tx.insert(trackingPolicy).values({
      id: uuidv7(),
      tenantId: clerk().tenantId,
      itemId,
      inspectionRequired: required,
      createdBy: clerk().id,
      updatedBy: clerk().id,
    }),
  );
}

function line(itemId: string, toLocationId: string, quantity = { value: '10', unit: 'NAR' }) {
  return { itemId, variantId: null, quantity, toLocationId };
}

function receiptBody(lines: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    sourceDocument: { type: 'goods_receipt', id: null, code: 'GR-1' },
    lines,
    ...overrides,
  };
}

async function receive(
  body: unknown,
  options: { granted?: ReadonlySet<string>; branch?: string } = {},
) {
  const command = receiveStockCommand({ branchId: options.branch ?? branchId(), ports });
  return executeCommand(await callerOf(clerk(), options.granted), command, body);
}

function supplierLocations() {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(location).where(eq(location.locationType, 'supplier')),
  );
}

const database = useTestDatabase();
useFixtureDatabase(database);

describe('receive stock', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T14 TC1 posts available stock into a receiving location', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(receiptBody([line(itemId, bin)]));
    const toKeyId = posted.lines[0]?.toStockKeyId ?? '';
    expect(posted.lines[0]).toMatchObject({ status: 'available', statusReason: null });
    const movements = await asUser(database, clerk(), (tx) => tx.select().from(movement));
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      movementType: 'receipt',
      businessDate: '2026-12-02',
      sourceDocumentType: 'goods_receipt',
      sourceDocumentCode: 'GR-1',
      postedByName: clerk().email,
    });
    const [stored] = await asUser(database, clerk(), (tx) => tx.select().from(movementLine));
    expect(stored).toMatchObject({
      toStockKeyId: toKeyId,
      quantityValue: '10.000000',
      lineNumber: 1,
    });
    expect(await balanceOf(toKeyId)).toBe('10.000000');
    expect(await countRows(balance)).toBe(1);
    expect(await supplierLocations()).toHaveLength(1);
  });

  it('INV-T14 TC2 reuses the supplier location and the stock key, and adds exactly', async () => {
    const itemId = await seedItem({ unit: 'NAR', decimals: 1 });
    const bin = await seedLocation('storage');
    await receive(receiptBody([line(itemId, bin, { value: '0.1', unit: 'NAR' })]));
    const { data: second } = await receive(
      receiptBody([line(itemId, bin, { value: '0.2', unit: 'NAR' })]),
    );
    expect(await supplierLocations()).toHaveLength(1);
    expect(await countRows(stockKey)).toBe(2);
    expect(await balanceOf(second.lines[0]?.toStockKeyId ?? '')).toBe('0.300000');
  });

  it('INV-T14 TC3 holds the stock when the item needs inspection', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await setInspectionRequired(itemId, true);
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(receiptBody([line(itemId, bin)]));
    expect(posted.lines[0]).toMatchObject({ status: 'quality_hold', statusReason: 'awaiting_qc' });
    const keys = await asUser(database, clerk(), (tx) => tx.select().from(stockKey));
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).toMatchObject({ status: 'quality_hold', statusReason: 'awaiting_qc' });
    }
  });

  it('INV-T14 TC5 names each stock key in line order', async () => {
    const first = await seedItem({ unit: 'NAR' });
    const second = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    const { data: posted } = await receive(receiptBody([line(first, bin), line(second, bin)]));
    expect(posted.lines.map((entry) => entry.itemId)).toEqual([first, second]);
    expect(posted.lines[0]?.toStockKeyId).not.toBe(posted.lines[1]?.toStockKeyId);
    const stored = await asUser(database, clerk(), (tx) => tx.select().from(movementLine));
    expect(stored.map((row) => row.id).sort()).toEqual([...posted.lineIds].sort());
    expect(stored.map((row) => row.lineNumber).sort()).toEqual([1, 2]);
  });

  it('INV-T14 TC6 stores the base quantity of another unit and how it was made', async () => {
    const itemId = await seedItem({ unit: 'GRM', decimals: 3 });
    const bin = await seedLocation('storage');
    const { data: posted } = await receive(
      receiptBody([line(itemId, bin, { value: '2', unit: 'KGM' })]),
    );
    expect(await balanceOf(posted.lines[0]?.toStockKeyId ?? '')).toBe('2000.000000');
    const [stored] = await asUser(database, clerk(), (tx) => tx.select().from(movementLine));
    expect(stored).toMatchObject({
      quantityValue: '2.000000',
      quantityUnit: 'KGM',
      conversionTier: 'standard',
      conversionFactor: '1000.000000000000',
    });
  });

  it('INV-T14 TC7 refuses a unit with no conversion and stores nothing', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const bin = await seedLocation('storage');
    await expect(receive(receiptBody([line(itemId, bin)]))).rejects.toMatchObject({
      fields: [{ field: 'lines.0.quantity' }],
    });
    expect(await countRows(movement)).toBe(0);
    expect(await countRows(balance)).toBe(0);
  });

  describe('refusals leave nothing behind', () => {
    async function expectNothingStored() {
      expect(await countRows(movement)).toBe(0);
      expect(await countRows(balance)).toBe(0);
      expect(await countRows(stockKey)).toBe(0);
    }

    it('INV-T14 TC8 refuses a missing location, one of another branch and an inactive item', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      const missing = uuidv7();
      await expect(receive(receiptBody([line(itemId, missing)]))).rejects.toMatchObject({
        fields: [{ field: 'toLocationId', message: expect.stringContaining(missing) }],
      });
      const elsewhere = await seedLocation('storage', 1);
      await expect(receive(receiptBody([line(itemId, elsewhere)]))).rejects.toMatchObject({
        fields: [{ field: 'toLocationId' }],
      });
      const inactiveItem = await seedItem({ unit: 'NAR', active: false });
      const bin = await seedLocation('storage');
      await expect(receive(receiptBody([line(inactiveItem, bin)]))).rejects.toMatchObject({
        fields: [{ field: 'lines.0.itemId' }],
      });
      await expectNothingStored();
    });

    it('INV-T14 TC8 refuses a production target, a lot and a branch outside the scope', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      const shop = await seedLocation('production');
      await expect(receive(receiptBody([line(itemId, shop)]))).rejects.toMatchObject({
        fields: [{ field: 'lines.0.toLocationId' }],
      });
      const bin = await seedLocation('storage');
      const withLot = { ...line(itemId, bin), lot: { code: 'L-1', attributes: [] } };
      await expect(receive(receiptBody([withLot]))).rejects.toMatchObject({
        fields: [{ field: 'lines.0.lot' }],
      });
      await expect(
        receive(receiptBody([line(itemId, bin)]), { branch: uuidv7() }),
      ).rejects.toMatchObject({
        fields: [{ field: 'branch' }],
      });
      await expectNothingStored();
    });

    it('INV-M2-T02b TC2 refuses a receipt line that sends only a handling unit', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      const bin = await seedLocation('storage');
      const withHandlingUnit = {
        ...line(itemId, bin),
        handlingUnit: { code: 'HU-1', typeKey: 'type_box' },
      };
      await expect(receive(receiptBody([withHandlingUnit]))).rejects.toMatchObject({
        refusalCode: trackingErrors.handlingUnitNotTracked.code,
        fields: [{ field: 'lines.0.handlingUnit', message: expect.stringContaining('HU-1') }],
      });
      await expectNothingStored();
    });

    it('INV-T14 TC9 rolls the first line back when the second fails', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      const bin = await seedLocation('storage');
      await expect(
        receive(receiptBody([line(itemId, bin), line(itemId, uuidv7())])),
      ).rejects.toMatchObject({ fields: [{ field: 'toLocationId' }] });
      await expectNothingStored();
    });
  });

  it('INV-T14 TC10 posts once for a retry and refuses the same id with another body', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    const body = receiptBody([line(itemId, bin)]);
    const first = await receive(body);
    const replay = await receive(body);
    expect(replay.data).toEqual(first.data);
    expect(await countRows(movement)).toBe(1);
    const changed = receiptBody([line(itemId, bin, { value: '11', unit: 'NAR' })], {
      commandId: body.commandId,
    });
    await expect(receive(changed)).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('INV-T14 TC11 refuses a caller without the receipt permission', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    await expect(
      receive(receiptBody([line(itemId, bin)]), { granted: new Set() }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await countRows(movement)).toBe(0);
  });

  it('INV-T35 TC4 refuses a variant of another item and stores nothing', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const otherItemId = await seedItem({ unit: 'NAR' });
    const [otherVariant] = await asUser(database, clerk(), (tx) =>
      tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.itemId, otherItemId)),
    );
    const foreignVariantId = otherVariant?.id ?? '';
    const bin = await seedLocation('receiving');
    await expect(
      receive(
        receiptBody([
          { itemId, variantId: foreignVariantId, quantity: { value: '1', unit: 'NAR' }, toLocationId: bin },
        ]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.variantId', message: expect.stringContaining(foreignVariantId) }],
    });
    expect(await countRows(movement)).toBe(0);
    expect(await countRows(balance)).toBe(0);
    expect(await countRows(stockKey)).toBe(0);
  });
});
