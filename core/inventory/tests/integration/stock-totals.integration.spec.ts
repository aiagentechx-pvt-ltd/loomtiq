import { withScopedTransaction } from '@loomtiq/tenancy';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { readStockTotals } from '../../index';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance } from '../../infra/schema';
import {
  branchId,
  clerk,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReadPorts } from './stock-read-fixture';
import { availableOwnKey, seedItem as seedItemCopy, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);
const ports = stockReadPorts();

const firstChange = new Date('2026-12-01T09:00:00.000Z');
const lastChange = new Date('2026-12-01T10:00:00.000Z');

type StockInput = Omit<Parameters<typeof availableOwnKey>[0], 'branchId'> & {
  onHand: string;
  onBranch?: 0 | 1;
  changedAt?: Date;
};

/** Writes a balance directly, so a test can choose its key, its sign and when it changed. */
async function seedStock({ onHand, onBranch = 0, changedAt = firstChange, ...key }: StockInput) {
  const stamp = { ...writeStamp(clerk()), at: changedAt };
  await asUser(database, clerk(), async (tx) => {
    const dimensions = availableOwnKey({ ...key, branchId: branchId(onBranch) });
    const stored = await internStockKey(tx, stamp, dimensions);
    await tx.insert(balance).values({
      ...stampInsert(stamp),
      branchId: dimensions.branchId,
      stockKeyId: stored.id,
      qtyBase: onHand,
    });
  });
}

const readTotals = (zeroTotalsChangedAfter?: Date) =>
  asUser(database, clerk(), (tx) =>
    readStockTotals(tx, { branchId: branchId(), ports, zeroTotalsChangedAfter }),
  );

describe('stock totals', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#489 INT-T05 TC10 sums an item at a location over its statuses and variants, exactly', async () => {
    const { itemId, variantId, baseUnitId } = await seedItemCopy(database, clerk(), 'ITEM-A');
    unitCodeOf.set(baseUnitId, 'KGM');
    const locationId = await seedLocation('storage');
    await seedStock({ itemId, locationId, onHand: '0.1', changedAt: lastChange });
    await seedStock({
      itemId,
      locationId,
      onHand: '0.2',
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    await seedStock({ itemId, locationId, onHand: '0.4', variantId });

    expect(await readTotals()).toEqual([
      {
        itemId,
        itemCode: 'ITEM-A',
        locationId,
        locationCode: expect.stringMatching(/^storage-/),
        quantity: { value: '0.7', unit: 'KGM' },
        lastChangedAt: lastChange,
      },
    ]);
  });

  it('#489 INT-T05 TC10 keeps items and locations apart and shows a total below zero', async () => {
    const [itemA, itemB] = [await seedItem({ unit: 'KGM' }), await seedItem({ unit: 'NAR' })];
    const [locationA, locationB] = [await seedLocation('storage'), await seedLocation('storage')];
    await seedStock({ itemId: itemA, locationId: locationA, onHand: '5' });
    await seedStock({ itemId: itemA, locationId: locationB, onHand: '-2' });
    await seedStock({ itemId: itemB, locationId: locationA, onHand: '3' });

    const totals = await readTotals();

    expect(totals).toHaveLength(3);
    expect(totals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: itemA,
          locationId: locationA,
          quantity: { value: '5', unit: 'KGM' },
        }),
        expect.objectContaining({
          itemId: itemA,
          locationId: locationB,
          quantity: { value: '-2', unit: 'KGM' },
        }),
        expect.objectContaining({
          itemId: itemB,
          locationId: locationA,
          quantity: { value: '3', unit: 'NAR' },
        }),
      ]),
    );
  });

  it('#489 INT-T05 TC10 leaves out a total of zero', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const locationId = await seedLocation('storage');
    await seedStock({ itemId, locationId, onHand: '4' });
    await seedStock({ itemId, locationId, onHand: '-4', status: 'blocked' });

    expect(await readTotals()).toEqual([]);
  });

  it.each([
    ['a virtual location', 'adjustment', {}],
    ['another branch', 'storage', { onBranch: 1 }],
    [
      'another party',
      'storage',
      { ownerKind: 'vendor_consigned', ownerPartyId: '01900000-0000-7000-8000-000000000001' },
    ],
  ] as const)('#489 INT-T05 TC10 leaves out stock of %s', async (_whose, locationType, key) => {
    const stock = { onBranch: 0, ...key } as const;
    const itemId = await seedItem({ unit: 'KGM' });
    const locationId = await seedLocation(locationType, stock.onBranch);
    await seedStock({ itemId, locationId, onHand: '7', ...stock });

    expect(await readTotals()).toEqual([]);
  });

  it('#489 INT-T05 TC10 gives a zero total only when it changed after the asked instant', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const locationId = await seedLocation('storage');
    await seedStock({ itemId, locationId, onHand: '0', changedAt: lastChange });

    expect(await readTotals(firstChange)).toMatchObject([
      { itemId, locationId, quantity: { value: '0', unit: 'KGM' }, lastChangedAt: lastChange },
    ]);
    expect(await readTotals(lastChange)).toEqual([]);
  });

  it('#489 INT-T05 TC11 sends the same number of statements for 3 items as for 30', async () => {
    const locationId = await seedLocation('storage');
    const seedItems = async (howMany: number) => {
      for (let index = 0; index < howMany; index += 1) {
        await seedStock({ itemId: await seedItem({ unit: 'KGM' }), locationId, onHand: '1' });
      }
    };
    const statementsOfRead = async () => {
      const { reader, statements, end } = countingReaderOf(database, clerk());
      try {
        const totals = await withScopedTransaction(reader.db, reader.auth, reader.resolver, (tx) =>
          readStockTotals(tx, { branchId: branchId(), ports }),
        );
        return { rows: totals.length, statements: statements() };
      } finally {
        await end();
      }
    };

    await seedItems(3);
    const few = await statementsOfRead();
    await seedItems(27);
    const many = await statementsOfRead();

    expect([few.rows, many.rows]).toEqual([3, 30]);
    expect(many.statements).toBe(few.statements);
  });
});
