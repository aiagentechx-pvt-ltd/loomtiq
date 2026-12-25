import type { LifeSpan, PickOrder } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  changeStatusCommand,
  generalIssueCommand,
  receiveStockCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { readPickOrder } from '../../application/read-pick-order';
import { allocationPorts, firstExpired } from './allocation-fixtures';
import {
  TODAY,
  YESTERDAY,
  portsToday,
  receiveInLot,
  seedLotTrackedItem,
} from './expired-stock-fixtures';
import { nar, pallet, receiveAt, unitItem } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpController, inventoryHttpRequest } from './inventory-http-fixture';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const EXTRA_ROWS = 3;
const SIX_MONTHS: LifeSpan = { amount: 6, unit: 'month' };
const IN_FOUR_MONTHS = '2027-05-01';

const firstExpiredPorts = { ...allocationPorts, allocationPolicy: () => firstExpired };

/** The tenant needs six months of life at dispatch. */
const sixMonthPorts = {
  ...firstExpiredPorts,
  shelfLifeRules: async () => ({
    receiptShortLife: 'warn' as const,
    dispatchMinimumLife: SIX_MONTHS,
  }),
};

type PickOrderPorts = Parameters<typeof readPickOrder>[1];

function pickOrderOf(
  query: { itemId?: string; placeId?: string },
  withPorts: PickOrderPorts = firstExpiredPorts,
  reader = stockReaderOf(database, clerk()),
): Promise<PickOrder> {
  const request = { query, branchId: branchId(), today: TODAY, at: new Date() };
  return readPickOrder(reader, withPorts, request);
}

const stockKeysOf = (read: PickOrder) => read.rows.map((row) => row.stockKeyId);

const lotsBelowMinimum = (read: PickOrder) =>
  read.rows.filter((row) => row.belowMinimumLife).map((row) => row.lot?.code);

function boxInLot(itemId: string, toLocationId: string, box: { code: string; expiryDate: string }) {
  return {
    itemId,
    variantId: null,
    quantity: nar('10'),
    toLocationId,
    lot: { code: `LOT-${box.code}`, expiryDate: box.expiryDate },
    handlingUnit: { code: box.code, typeKey: 'type_box', parent: pallet('P1') },
  };
}

describe('pick order of an item', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1552 TC1 lists the earliest expiry first and undated stock last', async () => {
    const itemId = await seedLotTrackedItem();
    const undated = await receiveInLot({ itemId, code: 'L1', expiryDate: null });
    const march = await receiveInLot({ itemId, code: 'L2', expiryDate: '2027-03-01' });
    const january = await receiveInLot({ itemId, code: 'L3', expiryDate: '2027-01-01' });

    const read = await pickOrderOf({ itemId });

    expect(read).toMatchObject({ policy: { id: 'policy_b', version: 1 }, ordered: true });
    expect(stockKeysOf(read)).toEqual([january, march, undated]);
    expect(read.rows[0]).toMatchObject({
      kind: 'loose',
      handlingUnit: null,
      lot: { code: 'L3' },
      expiryDate: '2027-01-01',
      onHand: qty('10', 'KGM'),
    });
  });

  it('#1552 TC2 a pallet is one row, ranked by the earliest expiry inside it', async () => {
    const storage = await seedLocation('storage');
    const itemId = await unitItem(true);
    await receiveAt(0, [
      boxInLot(itemId, storage, { code: 'B1', expiryDate: '2027-05-31' }),
      boxInLot(itemId, storage, { code: 'B2', expiryDate: '2027-02-28' }),
    ]);
    await receiveAt(0, [
      {
        ...boxInLot(itemId, storage, { code: 'B3', expiryDate: '2027-03-31' }),
        handlingUnit: { code: 'B3', typeKey: 'type_box', parent: null },
      },
    ]);

    const read = await pickOrderOf({ itemId });

    expect(read.rows).toEqual([
      expect.objectContaining({
        kind: 'unit',
        stockKeyId: null,
        handlingUnit: expect.objectContaining({ code: 'P1', typeKey: 'type_pallet' }),
        lot: null,
        expiryDate: '2027-02-28',
        onHand: nar('20'),
      }),
      expect.objectContaining({
        handlingUnit: expect.objectContaining({ code: 'B3' }),
        lot: expect.objectContaining({ code: 'LOT-B3' }),
      }),
    ]);
  });

  it('#1552 TC2 a pallet with an expired lot of another item is marked, as it leaves whole', async () => {
    const storage = await seedLocation('storage');
    const itemId = await unitItem(true);
    const otherItemId = await unitItem(true);
    await receiveAt(0, [
      boxInLot(itemId, storage, { code: 'B1', expiryDate: '2027-05-31' }),
      boxInLot(otherItemId, storage, { code: 'B2', expiryDate: YESTERDAY }),
    ]);

    const read = await pickOrderOf({ itemId });

    expect(read.rows).toEqual([
      expect.objectContaining({
        lot: null,
        expiryDate: YESTERDAY,
        onHand: nar('10'),
        belowMinimumLife: true,
      }),
    ]);
  });

  it("#1552 TC3 marks stock with less life than the tenant's dispatch minimum", async () => {
    const itemId = await seedLotTrackedItem();
    await receiveInLot({ itemId, code: 'SHORT', expiryDate: IN_FOUR_MONTHS });
    await receiveInLot({ itemId, code: 'EXACT', expiryDate: '2027-06-25' });
    await receiveInLot({ itemId, code: 'UNDATED', expiryDate: null });

    expect(lotsBelowMinimum(await pickOrderOf({ itemId }, sixMonthPorts))).toEqual(['SHORT']);
  });

  it("#1552 TC3 the item's own minimum replaces the tenant's", async () => {
    const itemId = await seedLotTrackedItem();
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
      dispatchMinimumLife: { amount: 1, unit: 'month' },
    });
    await receiveInLot({ itemId, code: 'L1', expiryDate: IN_FOUR_MONTHS });
    await receiveInLot({ itemId, code: 'L2', expiryDate: '2027-01-10' });

    expect(lotsBelowMinimum(await pickOrderOf({ itemId }, sixMonthPorts))).toEqual(['L2']);
  });

  it('#1552 TC4 marks only expired stock when there is no minimum', async () => {
    const itemId = await seedLotTrackedItem();
    await receiveInLot({ itemId, code: 'EXPIRED', expiryDate: YESTERDAY });
    await receiveInLot({ itemId, code: 'LAST_DAY', expiryDate: TODAY });

    expect(lotsBelowMinimum(await pickOrderOf({ itemId }))).toEqual(['EXPIRED']);
  });

  it('#1552 TC5 a first-in policy gives the oldest stock first and no order to follow', async () => {
    const itemId = await seedLotTrackedItem();
    const older = await receiveInLot({ itemId, code: 'L1', expiryDate: '2027-03-01' });
    const newer = await receiveInLot({ itemId, code: 'L2', expiryDate: '2027-01-01' });

    const read = await pickOrderOf({ itemId }, allocationPorts);

    expect(read.ordered).toBe(false);
    expect(stockKeysOf(read)).toEqual([older, newer]);
  });

  it('#1552 TC6 leaves out held stock, used stock, other branches and places not asked for', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    async function receiveOn(branch: 0 | 1, toLocationId: string): Promise<string> {
      const { data: received } = await runCommand(
        receiveStockCommand({ branchId: branchId(branch), ports }),
        {
          commandId: uuidv7(),
          businessDate: '2026-12-01',
          sourceDocument: null,
          lines: [{ itemId, variantId: null, quantity: qty('10', 'KGM'), toLocationId }],
        },
      );
      return received.lines[0]?.toStockKeyId ?? '';
    }
    const storage = await seedLocation('storage');
    const free = await receiveOn(0, storage);
    const partlyUsed = await receiveOn(0, await seedLocation('storage'));
    await receiveOn(1, await seedLocation('storage', 1));
    const held = await receiveOn(0, await seedLocation('storage'));
    await runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: TODAY,
      reasonCode: 'quality_hold',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: held,
          quantity: qty('10', 'KGM'),
          toStatus: 'quality_hold',
          toStatusReason: 'awaiting_qc',
        },
      ],
    });
    await runCommand(generalIssueCommand({ branchId: branchId(), ports: portsToday }), {
      commandId: uuidv7(),
      businessDate: TODAY,
      reasonCode: 'sample',
      lines: [{ stockKeyId: partlyUsed, quantity: qty('4', 'KGM') }],
    });

    const read = await pickOrderOf({ itemId });
    expect(read.rows.map(({ stockKeyId, onHand }) => ({ stockKeyId, onHand }))).toEqual([
      { stockKeyId: free, onHand: qty('10', 'KGM') },
      { stockKeyId: partlyUsed, onHand: qty('6', 'KGM') },
    ]);
    expect(stockKeysOf(await pickOrderOf({ itemId, placeId: storage }))).toEqual([free]);
  });

  it('#1552 TC7 the statement count does not grow with the rows', async () => {
    const storage = await seedLocation('storage');
    const itemId = await unitItem(true);
    async function receiveBoxes(first: number): Promise<void> {
      for (let index = first; index < first + EXTRA_ROWS; index += 1) {
        await receiveAt(0, [
          {
            ...boxInLot(itemId, storage, { code: `B${index}`, expiryDate: '2027-05-31' }),
            handlingUnit: {
              code: `B${index}`,
              typeKey: 'type_box',
              parent: pallet(`P${index}`),
            },
          },
        ]);
      }
    }
    const counting = countingReaderOf(database, clerk());
    async function statementsToRead(rows: number): Promise<number> {
      const before = counting.statements();
      const read = await pickOrderOf({ itemId }, sixMonthPorts, counting.reader);
      expect(read.rows).toHaveLength(rows);
      return counting.statements() - before;
    }

    try {
      await receiveBoxes(0);
      const forFew = await statementsToRead(EXTRA_ROWS);
      await receiveBoxes(EXTRA_ROWS);
      expect(await statementsToRead(EXTRA_ROWS + EXTRA_ROWS)).toBe(forFew);
    } finally {
      await counting.end();
    }
  });

  it('#1552 an item with no stock gives no rows', async () => {
    const itemId = await seedItem({ unit: 'KGM' });

    expect((await pickOrderOf({ itemId })).rows).toEqual([]);
  });

  it('#1552 refuses a query that names no item', async () => {
    await expect(pickOrderOf({})).rejects.toMatchObject({ fields: [{ field: 'itemId' }] });
  });

  it('#1552 the route judges the active branch on its own date', async () => {
    const itemId = await seedLotTrackedItem();
    await receiveInLot({ itemId, code: 'EXPIRED', expiryDate: YESTERDAY });
    const controller = inventoryHttpController(database, {
      ports: { ...ports, ...firstExpiredPorts, stockStates: () => ({ labels: [], rules: [] }) },
      businessDateOf: async () => TODAY,
    });

    const { data: read } = await controller.pickOrder(inventoryHttpRequest(branchId()), { itemId });

    expect(lotsBelowMinimum(read)).toEqual(['EXPIRED']);
  });
});
