import { AuthError } from '@loomtiq/auth';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { executeCommand, WriteError, WriteErrorCode } from '@loomtiq/write';
import { readCountMeasures } from '../../application/read-count-measures';
import { stockCountLine } from '../../infra/stock-count-schema';
import {
  cancelStockCountCommand,
  finishCountingCommand,
  openStockCountCommand,
  postStockCountCommand,
  readStockCounts,
  recordCountedQuantitiesCommand,
} from '../../index';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, measuresController } from './inventory-http-fixture';
import {
  cancelBody,
  finishBody,
  insertStockCount,
  openBody,
  postBody,
  readStoredCount,
  readStoredLines,
  receiveMany,
  recordBody,
  seedStockCountSeries,
  type StockCountFixtureState,
} from './stock-count-fixture';
import { stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

// A Thursday: the week runs from 21 to 24 Dec, the one before it from 14 to 17 Dec.
const BUSINESS_DATE = '2026-12-24';
const THIS_WEEK = { period: 'this_week' };
const NO_LINES = { matchedLines: 0, countedLines: 0 };
const COUNT_KEYS = new Set([
  'inventory.stock-count.save',
  'inventory.stock-count.edit',
  'inventory.stock-count.approve',
  'inventory.stock-count.cancel',
]);

interface CountInput {
  readonly state?: StockCountFixtureState;
  readonly postedOn?: string;
  readonly onBranch?: 0 | 1;
}

/** Stores a count of one line that matched the record. */
async function seedMatchedCount({ state = 'posted', postedOn, onBranch = 0 }: CountInput) {
  const locationId = await seedLocation('storage', onBranch);
  const itemId = await seedItem({ unit: 'NAR' });
  const received = await receiveStockAt(itemId, locationId, { ...qty('5', 'NAR'), onBranch });
  const { id } = await insertStockCount(database, {
    locationIds: [locationId],
    state,
    onBranch,
    postedOn,
  });
  const user = clerk();
  await asUser(database, user, (tx) =>
    tx.insert(stockCountLine).values({
      tenantId: user.tenantId,
      branchId: branchId(onBranch),
      createdBy: user.id,
      updatedBy: user.id,
      stockCountId: id,
      lineNo: 1,
      stockKeyId: received.data.lines[0]?.toStockKeyId ?? '',
      expectedBase: '5',
      countedValue: '5',
      countedUnit: 'NAR',
      countedBase: '5',
      countedById: user.id,
      countedByName: 'Sample Counter',
      countedAt: new Date('2026-12-14T09:00:00Z'),
    }),
  );
}

async function readAccuracy(user: SeededUser = clerk(), onBranch: 0 | 1 = 0) {
  const { accuracy } = await readCountMeasures(stockReaderOf(database, user), {
    branchId: branchId(onBranch),
    businessDate: BUSINESS_DATE,
    query: THIS_WEEK,
  });
  return accuracy;
}

const versionOf = async (stockCountId: string) =>
  (await readStoredCount(database, stockCountId))?.version ?? 0;

/** Opens a count of the place and records each line as `countedOf` says. */
async function openAndRecord(locationId: string, countedOf: (lineNo: number) => string) {
  const opened = await runCommand(
    openStockCountCommand({ branchId: branchId(), ports }),
    openBody([locationId]),
    COUNT_KEYS,
  );
  const { stockCountId } = opened.data;
  const lines = await readStoredLines(database, stockCountId);
  await runCommand(
    recordCountedQuantitiesCommand({ branchId: branchId(), ports }),
    recordBody(
      stockCountId,
      lines.map(({ id, lineNo }) => ({
        countLineId: id,
        counted: qty(countedOf(lineNo), 'NAR'),
      })),
    ),
    COUNT_KEYS,
  );
  return stockCountId;
}

const finish = async (stockCountId: string) =>
  runCommand(
    finishCountingCommand({ branchId: branchId() }),
    finishBody(stockCountId, await versionOf(stockCountId)),
    COUNT_KEYS,
  );

/** Posts as another person than the one who counted, on the business date. */
const post = async (stockCountId: string) =>
  executeCommand(
    await callerOf(tenantBranchUser(homeTenant(database), 0), COUNT_KEYS),
    postStockCountCommand({ branchId: branchId(), ports }),
    postBody(stockCountId, await versionOf(stockCountId), { businessDate: BUSINESS_DATE }),
  );

describe('count measures', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
    await seedStockCountSeries(database);
  });

  it('#1278 TC1 a posted count of 50 lines with one variance matches in 49 of 50', async () => {
    const locationId = await seedLocation('storage');
    await receiveMany(locationId, 50);
    const stockCountId = await openAndRecord(locationId, (lineNo) => (lineNo === 1 ? '2' : '1'));
    await finish(stockCountId);
    await post(stockCountId);

    expect(await readAccuracy()).toEqual({
      current: { matchedLines: 49, countedLines: 50 },
      previous: NO_LINES,
    });
  });

  it('#1278 TC2 a line counted as 10.000 matches a record of 10', async () => {
    const locationId = await seedLocation('storage');
    await receiveStockAt(await seedItem({ unit: 'NAR' }), locationId, qty('10', 'NAR'));
    const stockCountId = await openAndRecord(locationId, () => '10.000');
    await finish(stockCountId);
    await post(stockCountId);

    expect((await readAccuracy()).current).toEqual({ matchedLines: 1, countedLines: 1 });
  });

  it('#1278 TC3 leaves out counts in review and cancelled, and puts the week before in previous', async () => {
    await seedMatchedCount({ state: 'review' });
    await seedMatchedCount({ state: 'cancelled' });
    await seedMatchedCount({ postedOn: '2026-12-16' });

    expect(await readAccuracy()).toEqual({
      current: NO_LINES,
      previous: { matchedLines: 1, countedLines: 1 },
    });
  });

  it('#1278 TC3 counts the first and the last day of each window, and no day outside them', async () => {
    for (const postedOn of ['2026-12-13', '2026-12-14', '2026-12-17']) {
      await seedMatchedCount({ postedOn });
    }
    for (const postedOn of ['2026-12-18', '2026-12-20', '2026-12-21', '2026-12-24']) {
      await seedMatchedCount({ postedOn });
    }

    expect(await readAccuracy()).toEqual({
      current: { matchedLines: 2, countedLines: 2 },
      previous: { matchedLines: 2, countedLines: 2 },
    });
  });

  it('#1278 TC4 a list row shows its finish time and variance lines only once counting is finished', async () => {
    const [counted, open, cancelled] = [
      await seedLocation('storage'),
      await seedLocation('storage'),
      await seedLocation('storage'),
    ];
    for (const locationId of [counted, open, cancelled]) {
      await receiveMany(locationId, 2);
    }
    const inReview = await openAndRecord(counted, (lineNo) => (lineNo === 1 ? '3' : '1'));
    await finish(inReview);
    const counting = await openAndRecord(open, () => '3');
    const cancelledInReview = await openAndRecord(cancelled, () => '3');
    await finish(cancelledInReview);
    await runCommand(
      cancelStockCountCommand({ branchId: branchId() }),
      cancelBody(cancelledInReview, await versionOf(cancelledInReview)),
      COUNT_KEYS,
    );

    const { rows } = await readStockCounts(stockReaderOf(database, clerk()), { pageSize: 50 });

    const rowOf = (stockCountId: string) => rows.find((row) => row.stockCountId === stockCountId);
    const finishedAt = (await readStoredCount(database, inReview))?.finishedAt?.toISOString();
    expect(rowOf(inReview)).toMatchObject({ finishedAt, varianceLineCount: 1 });
    expect(rowOf(counting)).toMatchObject({ finishedAt: null, varianceLineCount: null });
    expect(rowOf(cancelledInReview)).toMatchObject({ finishedAt: null, varianceLineCount: null });
  });

  it('#1278 TC5 counts only the active branch, also for a user who sees both', async () => {
    await seedMatchedCount({ postedOn: BUSINESS_DATE, onBranch: 1 });

    expect((await readAccuracy(clerk(), 0)).current).toEqual(NO_LINES);
    expect((await readAccuracy(clerk(), 1)).current).toEqual({ matchedLines: 1, countedLines: 1 });
  });

  it('#1278 TC5 counts nothing of another tenant', async () => {
    await seedMatchedCount({ postedOn: BUSINESS_DATE });
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (stranger === undefined) throw new Error('The fixture needs a second tenant.');

    expect((await readAccuracy(stranger)).current).toEqual(NO_LINES);
  });

  it("#1278 TC5 the route answers for the active branch's business date", async () => {
    await seedMatchedCount({ postedOn: BUSINESS_DATE });
    const controller = measuresController(database, { businessDateOf: async () => BUSINESS_DATE });

    expect(await controller.countMeasures(inventoryHttpRequest(branchId()), THIS_WEEK)).toEqual({
      ['data']: { accuracy: { current: { matchedLines: 1, countedLines: 1 }, previous: NO_LINES } },
    });
  });

  it('#1278 TC5 the route refuses a caller without an active branch', async () => {
    await expect(
      measuresController(database).countMeasures(inventoryHttpRequest(null), THIS_WEEK),
    ).rejects.toThrow(AuthError);
  });

  it('#1278 TC5 the route refuses a period that is not listed', async () => {
    const controller = measuresController(database, { businessDateOf: async () => BUSINESS_DATE });
    const refusal = controller.countMeasures(inventoryHttpRequest(branchId()), {
      period: 'last_year',
    });

    await expect(refusal).rejects.toThrow(WriteError);
    await expect(refusal).rejects.toMatchObject({ code: WriteErrorCode.invalid });
  });
});
