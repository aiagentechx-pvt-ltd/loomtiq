import { AuthError } from '@loomtiq/auth';
import type { StockMeasures } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { readStockMeasures } from '../../application/read-stock-measures';
import { balance } from '../../infra/schema';
import { internStockKey } from '../../infra/stock-key-repository';
import {
  changeStatusCommand,
  putAwayHandlingUnitsCommand,
  setInspectionRequiredCommand,
} from '../../index';
import {
  DAY,
  factoryAt,
  nar,
  pallet,
  receiveAt,
  unitItem,
  unitReads,
} from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, measuresController } from './inventory-http-fixture';
import { stockReaderOf } from './stock-read-fixture';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const { storedUnit } = unitReads(database);

const NOTHING: StockMeasures = {
  stockLines: 0,
  heldStockLines: 0,
  packagesInInspection: 0,
  packagesAwaitingPutAway: 0,
};

type StockLine = Omit<Parameters<typeof availableOwnKey>[0], 'branchId' | 'itemId'> & {
  readonly onBranch?: 0 | 1;
  /** On-hand of each balance row of the line. */
  readonly onHand?: readonly string[];
};

/** Writes a stock line directly: a status, a place and balances that no single command makes. */
async function seedLine({ onBranch = 0, onHand = ['5'], ...dimensions }: StockLine) {
  const itemId = await seedItem({ unit: 'NAR' });
  const stamp = writeStamp(clerk());
  await asUser(database, clerk(), async (tx) => {
    const key = availableOwnKey({ ...dimensions, itemId, branchId: branchId(onBranch) });
    const { id: stockKeyId } = await internStockKey(tx, stamp, key);
    await tx.insert(balance).values(
      onHand.map((qtyBase, stripe) => ({
        ...stampInsert(stamp),
        branchId: key.branchId,
        stockKeyId,
        stripe,
        qtyBase,
      })),
    );
  });
}

const readMeasures = (user: SeededUser = clerk(), onBranch: 0 | 1 = 0) =>
  readStockMeasures(stockReaderOf(database, user), branchId(onBranch));

const requireInspection = (itemId: string) =>
  runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired: true,
  });

const boxOf = (itemId: string, placeId: string, code: string) => ({
  itemId,
  variantId: null,
  quantity: nar('10'),
  toLocationId: placeId,
  handlingUnit: { code, typeKey: 'type_box', parent: pallet('P1') },
});

describe('stock measures', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1277 TC1 counts blocked, damaged and failed stock as held, and stock that waits for inspection not', async () => {
    const locationId = await seedLocation('storage');
    await seedLine({ locationId, status: 'blocked' });
    await seedLine({ locationId, status: 'damaged' });
    await seedLine({ locationId, status: 'quality_hold', statusReason: 'failed_check' });
    await seedLine({ locationId, status: 'quality_hold', statusReason: 'awaiting_qc' });
    await seedLine({ locationId, status: 'quality_hold', statusReason: 'awaiting_qc' });
    for (let line = 0; line < 5; line += 1) {
      await seedLine({ locationId });
    }

    expect(await readMeasures()).toMatchObject({ stockLines: 10, heldStockLines: 3 });
  });

  it('#1277 TC1 counts a hold without a reason as held', async () => {
    const locationId = await seedLocation('storage');
    await seedLine({ locationId, status: 'quality_hold', statusReason: null });

    expect(await readMeasures()).toMatchObject({ stockLines: 1, heldStockLines: 1 });
  });

  it('#1277 TC1 counts a line once whatever its balance rows, and a line that is used up not at all', async () => {
    const locationId = await seedLocation('storage');
    await seedLine({ locationId, onHand: ['2', '3'] });
    await seedLine({ locationId, onHand: ['2', '-2'] });

    expect(await readMeasures()).toMatchObject({ stockLines: 1 });
  });

  it('#1277 TC2 leaves stock at a production place out of every count', async () => {
    const locationId = await seedLocation('production');
    await seedLine({ locationId, status: 'blocked' });
    await seedLine({ locationId, status: 'quality_hold', statusReason: 'awaiting_qc' });

    expect(await readMeasures()).toEqual(NOTHING);
  });

  it('#1277 TC3 counts the cartons of a pallet and a loose line as packages in inspection', async () => {
    const dock = await seedLocation('receiving');
    const itemId = await unitItem();
    await requireInspection(itemId);
    await receiveAt(0, [
      boxOf(itemId, dock, 'B1'),
      boxOf(itemId, dock, 'B2'),
      boxOf(itemId, dock, 'B3'),
    ]);
    await seedLine({ locationId: dock, status: 'quality_hold', statusReason: 'awaiting_qc' });

    expect(await readMeasures()).toEqual({ ...NOTHING, stockLines: 4, packagesInInspection: 4 });
  });

  it('#1277 TC4 a released carton awaits put-away until it is put away', async () => {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('storage');
    const itemId = await unitItem();
    await requireInspection(itemId);
    const received = await receiveAt(0, [boxOf(itemId, dock, 'B1')]);
    expect(await readMeasures()).toEqual({ ...NOTHING, stockLines: 1, packagesInInspection: 1 });

    await runCommand(changeStatusCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: received.data.lines.map(({ toStockKeyId }) => ({
        stockKeyId: toStockKeyId,
        quantity: nar('10'),
        toStatus: 'available',
        toStatusReason: null,
      })),
    });
    expect(await readMeasures()).toEqual({ ...NOTHING, stockLines: 1, packagesAwaitingPutAway: 1 });

    const box = await storedUnit('B1');
    await runCommand(putAwayHandlingUnitsCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [{ handlingUnitId: box.id, toLocationId: bay }],
    });
    expect(await readMeasures()).toEqual({ ...NOTHING, stockLines: 1 });
  });

  it('#1277 TC4 a carton with some stock not released waits for inspection, not for put-away', async () => {
    const dock = await seedLocation('receiving');
    const [released, held] = [await unitItem(), await unitItem()];
    await requireInspection(held);
    await receiveAt(0, [boxOf(released, dock, 'B1'), boxOf(held, dock, 'B1')]);

    expect(await readMeasures()).toEqual({ ...NOTHING, stockLines: 2, packagesInInspection: 1 });
  });

  it('#1277 TC5 counts only the active branch, also for a user who sees both', async () => {
    await seedLine({ locationId: await seedLocation('storage', 1), onBranch: 1 });

    expect(await readMeasures(clerk(), 0)).toEqual(NOTHING);
    expect(await readMeasures(clerk(), 1)).toMatchObject({ stockLines: 1 });
  });

  it('#1277 TC5 counts nothing of another tenant', async () => {
    await seedLine({ locationId: await seedLocation('storage') });
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (stranger === undefined) throw new Error('The fixture needs a second tenant.');

    expect(await readMeasures(stranger)).toEqual(NOTHING);
  });

  it('#1277 TC5 the route answers the active branch', async () => {
    await seedLine({ locationId: await seedLocation('storage') });

    expect(
      await measuresController(database).stockMeasures(inventoryHttpRequest(branchId())),
    ).toEqual({ ['data']: { ...NOTHING, stockLines: 1 } });
  });

  it('#1277 TC5 the route refuses a caller without an active branch', async () => {
    await expect(
      measuresController(database).stockMeasures(inventoryHttpRequest(null)),
    ).rejects.toThrow(AuthError);
  });
});
