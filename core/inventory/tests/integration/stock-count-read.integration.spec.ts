import { eq } from 'drizzle-orm';
import {
  stockCountLimits,
  stockCountReviewSchema,
  stockCountSheetSchema,
} from '@loomtiq/contracts';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  cancelStockCountCommand,
  finishCountingCommand,
  openStockCountCommand,
  readStockCountReview,
  readStockCountSheet,
  readStockCounts,
  recordCountedQuantitiesCommand,
} from '../../index';
import type { InventoryPorts } from '../../application/ports';
import { balance } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  cancelBody,
  COUNT_CANCEL,
  COUNT_EDIT,
  COUNT_SAVE,
  finishBody,
  openBody,
  recordAllLines,
  readStoredCount,
  readStoredLines,
  receiveAt,
  receiveMany,
  recordBody,
  seedStockCountSeries,
} from './stock-count-fixture';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

let counting: CountingDatabase;

beforeAll(async () => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

const wholePage = { pageSize: 500 };
const readPorts = stockReadPorts();

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

function countPorts(maxLines?: number): InventoryPorts {
  if (maxLines === undefined) {
    return ports;
  }
  return { ...ports, stockCountRules: () => ({ maxLines }) };
}

async function runOpen(body: unknown, options: { factoryPorts?: InventoryPorts } = {}) {
  return executeCommand(
    await callerOf(clerk(), COUNT_SAVE),
    openStockCountCommand({ branchId: branchId(), ports: options.factoryPorts ?? ports }),
    body,
  );
}

async function runRecord(body: unknown) {
  return executeCommand(
    await callerOf(clerk(), COUNT_EDIT),
    recordCountedQuantitiesCommand({ branchId: branchId(), ports }),
    body,
  );
}

async function runFinish(body: unknown) {
  return executeCommand(
    await callerOf(clerk(), COUNT_EDIT),
    finishCountingCommand({ branchId: branchId() }),
    body,
  );
}

async function runCancel(body: unknown) {
  return executeCommand(
    await callerOf(clerk(), COUNT_CANCEL),
    cancelStockCountCommand({ branchId: branchId() }),
    body,
  );
}

async function stockOnPlace(lineCount: number): Promise<string> {
  const placeId = await seedLocation('storage');
  if (lineCount <= 3) {
    for (let made = 0; made < lineCount; made += 1) {
      const itemId = await seedItem({ unit: 'NAR' });
      await receiveAt({ itemId, locationId: placeId, value: '1', unit: 'NAR' });
    }
  } else {
    await receiveMany(placeId, lineCount);
  }
  return placeId;
}

/**
 * TC5 seeds 5,600 stock keys through real receipts before it reads anything; the reads stay well
 * under a second, but the seeding alone can pass the default 60 s on a loaded machine.
 */
const SEED_5600_KEYS_TIMEOUT_MS = 240_000;

describe('CNT-T06 read stock counts', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
    await seedStockCountSeries(database);
  });

  it('CNT-T06 TC1 lists counts newest first with line totals, filters by state and pages', async () => {
    const placeA = await stockOnPlace(1);
    const placeB = await stockOnPlace(1);
    const placeC = await stockOnPlace(1);
    const counting = await runOpen(openBody([placeA]));
    const reviewOpened = await runOpen(openBody([placeB]));
    const reviewLines = await readStoredLines(database, reviewOpened.data.stockCountId);
    await recordAllLines({
      runRecord,
      stockCountId: reviewOpened.data.stockCountId,
      lines: reviewLines,
      counted: qty('1', 'NAR'),
    });
    const reviewStored = await readStoredCount(database, reviewOpened.data.stockCountId);
    if (!reviewStored) {
      throw new Error('The review count was not stored.');
    }
    await runFinish(finishBody(reviewOpened.data.stockCountId, reviewStored.version));
    const cancelledOpened = await runOpen(openBody([placeC]));
    const cancelledStored = await readStoredCount(database, cancelledOpened.data.stockCountId);
    if (!cancelledStored) {
      throw new Error('The cancelled count was not stored.');
    }
    await runCancel(cancelBody(cancelledOpened.data.stockCountId, cancelledStored.version));

    const all = await readStockCounts(readerOf(), wholePage);
    expect(all.rows.map((row) => row.stockCountId)).toEqual([
      cancelledOpened.data.stockCountId,
      reviewOpened.data.stockCountId,
      counting.data.stockCountId,
    ]);
    expect(all.rows[0]).toMatchObject({
      state: 'cancelled',
      lineCount: 1,
      countedLineCount: 0,
    });
    expect(all.rows[1]).toMatchObject({
      state: 'review',
      lineCount: 1,
      countedLineCount: 1,
    });
    expect(all.rows[2]).toMatchObject({
      state: 'counting',
      lineCount: 1,
      countedLineCount: 0,
    });

    const reviewOnly = await readStockCounts(readerOf(), { state: 'review', pageSize: 50 });
    expect(reviewOnly.rows).toHaveLength(1);
    expect(reviewOnly.rows[0]?.stockCountId).toBe(reviewOpened.data.stockCountId);

    const firstPage = await readStockCounts(readerOf(), { pageSize: 1 });
    expect(firstPage.rows).toHaveLength(1);
    expect(firstPage.nextPageToken).not.toBeNull();
    const secondPage = await readStockCounts(readerOf(), {
      pageSize: 1,
      pageToken: firstPage.nextPageToken ?? undefined,
    });
    expect(secondPage.rows).toHaveLength(1);
    expect(secondPage.rows[0]?.stockCountId).toBe(reviewOpened.data.stockCountId);
    const lastPage = await readStockCounts(readerOf(), {
      pageSize: 1,
      pageToken: secondPage.nextPageToken ?? undefined,
    });
    expect(lastPage.rows[0]?.stockCountId).toBe(counting.data.stockCountId);
    expect(lastPage.nextPageToken).toBeNull();
  });

  it('CNT-T06 TC2 hides expected on a blind count sheet and shows it otherwise', async () => {
    const blindPlace = await stockOnPlace(1);
    const sightedPlace = await stockOnPlace(1);
    const blind = await runOpen(openBody([blindPlace], { blind: true }));
    const blindSheet = await readStockCountSheet(readerOf(), readPorts, blind.data.stockCountId);
    if (!blindSheet) {
      throw new Error('The blind count sheet was missing.');
    }
    expect(blindSheet.blind).toBe(true);
    expect(blindSheet.lines.every((line) => line.expected === null)).toBe(true);
    expect(blindSheet.lines[0]?.baseUnit).toBe('NAR');

    const sighted = await runOpen(openBody([sightedPlace]));
    const sightedSheet = await readStockCountSheet(
      readerOf(),
      readPorts,
      sighted.data.stockCountId,
    );
    if (!sightedSheet) {
      throw new Error('The sighted count sheet was missing.');
    }
    expect(sightedSheet.lines[0]?.expected).toEqual({ value: '1', unit: 'NAR' });
  });

  it('CNT-T06 TC3 returns exact review quantities, reserved and varianceLineCount', async () => {
    const placeId = await seedLocation('storage');
    const itemWithVariance = await seedItem({ unit: 'NAR' });
    const itemMatched = await seedItem({ unit: 'NAR' });
    const varianceKeyId = await receiveAt({
      itemId: itemWithVariance,
      locationId: placeId,
      value: '10',
      unit: 'NAR',
    });
    await receiveAt({
      itemId: itemMatched,
      locationId: placeId,
      value: '5',
      unit: 'NAR',
    });
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '3' }).where(eq(balance.stockKeyId, varianceKeyId)),
    );
    const opened = await runOpen(openBody([placeId]));
    const lines = await readStoredLines(database, opened.data.stockCountId);
    const varianceLine = lines.find((row) => row.stockKeyId === varianceKeyId);
    const matchedLine = lines.find((row) => row.stockKeyId !== varianceKeyId);
    if (!varianceLine || !matchedLine) {
      throw new Error('The count is missing a variance or a matched line.');
    }
    await runRecord(
      recordBody(opened.data.stockCountId, [
        { countLineId: varianceLine.id, counted: qty('8', 'NAR') },
        { countLineId: matchedLine.id, counted: qty('5', 'NAR') },
      ]),
    );
    const stored = await readStoredCount(database, opened.data.stockCountId);
    if (!stored) {
      throw new Error('The count was not stored.');
    }
    await runFinish(finishBody(opened.data.stockCountId, stored.version));
    const review = await readStockCountReview(readerOf(), readPorts, opened.data.stockCountId);
    if (!review) {
      throw new Error('The review was missing.');
    }
    const reviewLine = review.lines.find((row) => row.countLineId === varianceLine.id);
    expect(reviewLine?.expected).toEqual({ value: '10', unit: 'NAR' });
    expect(reviewLine?.counted).toEqual({ value: '8', unit: 'NAR' });
    expect(reviewLine?.variance).toEqual({ value: '-2', unit: 'NAR' });
    expect(reviewLine?.reserved).toEqual({ value: '3', unit: 'NAR' });
    expect(review.varianceLineCount).toBe(1);
    expect(review.postedMovementIds).toEqual([]);
  });

  it('CNT-T06 TC4 returns null for a sheet and review outside the caller scope', async () => {
    const tenant = homeTenant(database);
    const otherBranch = tenantBranchId(tenant, 1);
    const otherBranchPlace = await seedLocation('storage', 1);
    const branchOne = tenantBranchUser(tenant, 1);
    await seedStockCountSeries(database, 1);
    const itemOnOther = await seedItem({ unit: 'NAR' });
    await receiveStockAt(itemOnOther, otherBranchPlace, { ...qty('1', 'NAR'), onBranch: 1 });
    const opened = await executeCommand(
      await callerOf(branchOne, COUNT_SAVE),
      openStockCountCommand({ branchId: otherBranch, ports }),
      openBody([otherBranchPlace]),
    );
    const homeReader = stockReaderOf(database, tenantBranchUser(tenant, 0));
    expect(await readStockCountSheet(homeReader, readPorts, opened.data.stockCountId)).toBeNull();
    expect(await readStockCountReview(homeReader, readPorts, opened.data.stockCountId)).toBeNull();

    const branchReader = stockReaderOf(database, branchOne);
    expect(
      await readStockCountSheet(branchReader, readPorts, opened.data.stockCountId),
    ).not.toBeNull();
  });

  it(
    'CNT-T06 TC5 sends the same statements for a sheet of 3, 600 and 5,000 lines and for a 5,000-line review',
    async () => {
      const ceiling = stockCountLimits.linesCeiling;
      const factoryPorts = countPorts(ceiling);
      async function linesReady(keyCount: number) {
        const placeId = await stockOnPlace(keyCount);
        const opened = await runOpen(openBody([placeId]), { factoryPorts });
        return opened.data.stockCountId;
      }

      function statementReader() {
        return {
          ...stockReaderOf(database, clerk()),
          db: counting.db,
        };
      }

      async function statementsOfSheet(keyCount: number): Promise<number> {
        const stockCountId = await linesReady(keyCount);
        counting.reset();
        const sheet = await readStockCountSheet(statementReader(), readPorts, stockCountId);
        expect(stockCountSheetSchema.safeParse(sheet).success).toBe(true);
        return counting.statements();
      }

      async function statementsOfReview(keyCount: number): Promise<number> {
        const stockCountId = await linesReady(keyCount);
        const lines = await readStoredLines(database, stockCountId);
        await recordAllLines({
          runRecord,
          stockCountId,
          lines,
          counted: qty('1', 'NAR'),
        });
        const stored = await readStoredCount(database, stockCountId);
        if (!stored) {
          throw new Error(`The stock count ${stockCountId} was not stored.`);
        }
        await runFinish(finishBody(stockCountId, stored.version));
        counting.reset();
        const review = await readStockCountReview(statementReader(), readPorts, stockCountId);
        expect(stockCountReviewSchema.safeParse(review).success).toBe(true);
        expect(review?.lines.length).toBe(keyCount);
        return counting.statements();
      }

      const three = await statementsOfSheet(3);
      await database.reset();
      unitCodeOf.clear();
      await seedStockCountSeries(database);
      const sixHundred = await statementsOfSheet(600);
      await database.reset();
      unitCodeOf.clear();
      await seedStockCountSeries(database);
      const fiveThousand = await statementsOfSheet(ceiling);
      expect(sixHundred).toBe(three);
      expect(fiveThousand).toBe(three);

      await database.reset();
      unitCodeOf.clear();
      await seedStockCountSeries(database);
      const reviewFive = await statementsOfReview(ceiling);
      expect(reviewFive).toBe(three);
    },
    SEED_5600_KEYS_TIMEOUT_MS,
  );
});
