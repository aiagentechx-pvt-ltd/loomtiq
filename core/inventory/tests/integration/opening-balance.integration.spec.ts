import { eq } from 'drizzle-orm';
import { trackingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { openingBalanceCommand } from '../../index';
import {
  balance,
  itemVariantCopy,
  location,
  movement,
  movementLine,
  stockKey,
} from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

function openingBody(lines: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-03',
    lines,
    ...overrides,
  };
}

function openingLine(input: {
  itemId: string;
  toLocationId: string;
  quantity: { value: string; unit: string };
  status?: 'available' | 'quality_hold';
}) {
  return {
    itemId: input.itemId,
    variantId: null,
    quantity: input.quantity,
    toLocationId: input.toLocationId,
    status: input.status ?? 'available',
  };
}

async function postOpening(body: unknown) {
  return runCommand(openingBalanceCommand({ branchId: branchId(), ports }), body);
}

describe('opening balance', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T25 TC1 opens fabric and held pieces from the opening location', async () => {
    const fabricId = await seedItem({ unit: 'MTR' });
    const pieceId = await seedItem({ unit: 'NAR' });
    const rack = await seedLocation('storage');
    const quality = await seedLocation('quality');
    const { data: posted } = await postOpening(
      openingBody([
        openingLine({ itemId: fabricId, toLocationId: rack, quantity: qty('120', 'MTR') }),
        openingLine({
          itemId: pieceId,
          toLocationId: quality,
          quantity: qty('40', 'NAR'),
          status: 'quality_hold',
        }),
      ]),
    );
    expect(posted.lines).toHaveLength(2);
    expect(posted.lines[0]).toMatchObject({
      itemId: fabricId,
      status: 'available',
      statusReason: null,
    });
    expect(posted.lines[1]).toMatchObject({
      itemId: pieceId,
      status: 'quality_hold',
      statusReason: null,
    });
    expect(await balanceOf(posted.lines[0]?.toStockKeyId ?? '')).toBe('120.000000');
    expect(await balanceOf(posted.lines[1]?.toStockKeyId ?? '')).toBe('40.000000');

    const openings = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.locationType, 'opening')),
    );
    expect(openings).toHaveLength(1);
    const [header] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, posted.movementId)),
    );
    expect(header).toMatchObject({ movementType: 'opening_balance' });
    const lines = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(movementLine)
        .where(eq(movementLine.movementId, posted.movementId))
        .orderBy(movementLine.lineNumber),
    );
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const [fromKey] = await asUser(database, clerk(), (tx) =>
        tx.select().from(stockKey).where(eq(stockKey.id, line.fromStockKeyId)),
      );
      expect(fromKey?.locationId).toBe(openings[0]?.id);
    }
  });

  it('INV-T25 TC2 stores a convertible unit in base and refuses one that is not', async () => {
    const itemId = await seedItem({ unit: 'GRM', decimals: 3 });
    const rack = await seedLocation('storage');
    const { data: posted } = await postOpening(
      openingBody([openingLine({ itemId, toLocationId: rack, quantity: qty('2', 'KGM') })]),
    );
    const keyId = posted.lines[0]?.toStockKeyId ?? '';
    expect(await balanceOf(keyId)).toBe('2000.000000');
    const lines = await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.toStockKeyId, keyId)),
    );
    expect(lines[0]?.quantityUnit).toBe('KGM');
    expect(lines[0]?.conversionTier).toBe('standard');
    expect(lines[0]?.conversionFactor).toBe('1000.000000000000');

    const other = await seedItem({ unit: 'KGM' });
    await expect(
      postOpening(
        openingBody([
          openingLine({ itemId: other, toLocationId: rack, quantity: qty('1', 'NAR') }),
        ]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.quantity' }],
    });
  });

  it('INV-T25 TC3 opens into production and refuses receiving', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const shop = await seedLocation('production');
    const { data: posted } = await postOpening(
      openingBody([openingLine({ itemId, toLocationId: shop, quantity: qty('7', 'NAR') })]),
    );
    expect(await balanceOf(posted.lines[0]?.toStockKeyId ?? '')).toBe('7.000000');

    const dock = await seedLocation('receiving');
    const before = await countRows(movement);
    await expect(
      postOpening(
        openingBody([openingLine({ itemId, toLocationId: dock, quantity: qty('1', 'NAR') })]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.toLocationId' }],
    });
    expect(await countRows(movement)).toBe(before);
  });

  it('INV-T25 TC4 finds no opening rows when the ledger is filtered by adjustment', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const rack = await seedLocation('storage');
    await postOpening(
      openingBody([openingLine({ itemId, toLocationId: rack, quantity: qty('15', 'NAR') })]),
    );
    const openings = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'opening_balance')),
    );
    expect(openings).toHaveLength(1);
    const adjustments = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'adjustment')),
    );
    expect(adjustments).toHaveLength(0);
  });

  it('INV-T25 TC5 refuses unitCost and posts the same line without it', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const rack = await seedLocation('storage');
    const withCost = {
      ...openingLine({ itemId, toLocationId: rack, quantity: qty('3', 'NAR') }),
      unitCost: { amount: '12.50', currency: 'USD', unit: 'NAR' },
    };
    await expect(postOpening(openingBody([withCost]))).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.unitCost',
          message: expect.stringContaining('not supported yet'),
        },
      ],
    });
    expect(await countRows(movement)).toBe(0);
    expect(await countRows(stockKey)).toBe(0);

    const { data: posted } = await postOpening(
      openingBody([openingLine({ itemId, toLocationId: rack, quantity: qty('3', 'NAR') })]),
    );
    expect(await balanceOf(posted.lines[0]?.toStockKeyId ?? '')).toBe('3.000000');
  });

  it('INV-M2-T02b TC1 refuses an opening line with a lot or a handling unit and stores nothing', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const rack = await seedLocation('storage');
    const line = openingLine({ itemId, toLocationId: rack, quantity: qty('10', 'NAR') });
    await expect(
      postOpening(openingBody([{ ...line, lot: { code: 'LOT-1' } }])),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotNotTracked.code,
      fields: [{ field: 'lines.0.lot' }],
    });
    expect(await countRows(movement)).toBe(0);
    expect(await countRows(stockKey)).toBe(0);
    expect(await countRows(balance)).toBe(0);

    await expect(
      postOpening(openingBody([{ ...line, handlingUnit: { code: 'HU-1', typeKey: 'type_box' } }])),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.handlingUnitNotTracked.code,
      fields: [{ field: 'lines.0.handlingUnit', message: expect.stringContaining('HU-1') }],
    });
    expect(await countRows(movement)).toBe(0);
    expect(await countRows(stockKey)).toBe(0);
    expect(await countRows(balance)).toBe(0);
  });

  it('INV-T35 TC4b refuses a variant of another item on opening and stores nothing', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const otherItemId = await seedItem({ unit: 'NAR' });
    const [otherVariant] = await asUser(database, clerk(), (tx) =>
      tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.itemId, otherItemId)),
    );
    expect(otherVariant?.id).toBeTruthy();
    const foreignVariantId = otherVariant?.id ?? '';
    const rack = await seedLocation('storage');
    const movementsBefore = await countRows(movement);
    const balancesBefore = await countRows(balance);
    const keysBefore = await countRows(stockKey);
    const foreignOpening = openingBody([
      {
        ...openingLine({ itemId, toLocationId: rack, quantity: qty('1', 'NAR') }),
        variantId: foreignVariantId,
      },
    ]);
    await expect(postOpening(foreignOpening)).rejects.toMatchObject({
      fields: [{ field: 'lines.0.variantId', message: expect.stringContaining(foreignVariantId) }],
    });
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await countRows(balance)).toBe(balancesBefore);
    expect(await countRows(stockKey)).toBe(keysBefore);
  });

  it('INV-T25 TC6 refuses another branch and replays the same command id', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const homeRack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    await expect(
      postOpening(
        openingBody([openingLine({ itemId, toLocationId: elsewhere, quantity: qty('2', 'NAR') })]),
      ),
    ).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
    expect(await countRows(movement)).toBe(0);

    const body = openingBody([
      openingLine({ itemId, toLocationId: homeRack, quantity: qty('5', 'NAR') }),
    ]);
    const first = await postOpening(body);
    const replay = await postOpening(body);
    expect(replay.data).toEqual(first.data);
    const openings = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.movementType, 'opening_balance')),
    );
    expect(openings).toHaveLength(1);
    await expect(
      postOpening(
        openingBody([openingLine({ itemId, toLocationId: homeRack, quantity: qty('9', 'NAR') })], {
          commandId: body.commandId,
        }),
      ),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
