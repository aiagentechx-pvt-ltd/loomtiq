import { eq } from 'drizzle-orm';
import { AuthErrorCode } from '@loomtiq/auth';
import { stockCheckSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, countingDatabase, type SeededUser } from '@loomtiq/testing';
import type { IntegrationPorts } from '../../application/ports';
import {
  readConnectionsDueForStockCheck,
  readLatestStockCheck,
  readStockCheck,
} from '../../application/read-stock-check';
import { runStockCheckCommand, scheduledStockCheckCommand } from '../../application/stock-check';
import type { StockTotal } from '../../domain/stock-comparison';
import { run as runTable } from '../../infra/delivery-schema';
import {
  administrator,
  auditedChanges,
  connectBranch,
  reader,
  refusalOf,
  run,
} from './connection-fixture';
import { insertSnapshot, insertSnapshotLine, takenAt } from './reconciliation-fixture';
import { branchOf, database, home, savedAt } from './setup-fixture';

const MINUTE_MS = 60_000;
const minutesBeforeFile = (minutes: number) => new Date(takenAt.getTime() - minutes * MINUTE_MS);

function total(itemCode: string, value: string, changes: Partial<StockTotal> = {}): StockTotal {
  return {
    itemCode,
    locationCode: 'LOC-A',
    quantity: { value, unit: 'KGM' },
    lastChangedAt: minutesBeforeFile(60),
    ...changes,
  };
}

/** Inventory's answer, with the questions it was asked. */
function stockPort(totals: readonly StockTotal[]) {
  const asked: Parameters<IntegrationPorts['stockTotals']>[1][] = [];
  const stockTotals: IntegrationPorts['stockTotals'] = (_tx, filter) => {
    asked.push(filter);
    return Promise.resolve(totals);
  };
  return { asked, stockTotals };
}

const inserting = <T>(insert: (tx: AppDatabase) => Promise<T>) =>
  asUser(database, administrator(), insert);

describe('a stock check', () => {
  let connectionId: string;

  beforeEach(async () => {
    await database.reset();
    ({ connectionId } = await connectBranch());
  });

  type FileLine = Omit<Parameters<typeof insertSnapshotLine>[2], 'snapshotId'>;

  const storeFile = (lines: readonly FileLine[], importedAt = savedAt) =>
    inserting(async (tx) => {
      const file = { connectionId, importedAt, rowCount: lines.length };
      const snapshotId = await insertSnapshot(tx, home(), file);
      for (const [index, line] of lines.entries()) {
        await insertSnapshotLine(tx, home(), { snapshotId, rowNumber: index + 2, ...line });
      }
      return snapshotId;
    });

  type As = { user?: SeededUser; granted?: string[]; db?: AppDatabase };

  const check = (totals: readonly StockTotal[], as: As = {}) =>
    run(runStockCheckCommand(stockPort(totals)), { commandId: uuidv7(), connectionId }, as);

  const storedCheck = async (totals: readonly StockTotal[]) => {
    const { checkId } = await check(totals);
    return stockCheckSchema.parse(await readStockCheck(reader(), checkId));
  };

  it('#499 TC3 lists each difference with its result, and counts the rest', async () => {
    const snapshotId = await storeFile([
      { itemCode: 'item_a', quantityValue: '9.5' },
      { itemCode: 'item_there', quantityValue: '3' },
      { itemCode: 'item_moved', quantityValue: '7' },
      { itemCode: 'item_same', quantityValue: '4' },
    ]);

    const checked = await storedCheck([
      total('item_a', '10'),
      total('item_here', '2'),
      total('item_moved', '6', { lastChangedAt: savedAt }),
      total('item_same', '4.0'),
    ]);

    expect(checked).toMatchObject({
      connectionId,
      snapshot: { id: snapshotId, takenAt: takenAt.toISOString(), rowCount: 4 },
      trigger: 'person',
      totals: {
        compared: 5,
        matched: 1,
        mismatched: 1,
        inFlight: 1,
        unitDiffers: 0,
        onlyHere: 1,
        onlyThere: 1,
      },
    });
    expect(checked.rows).toEqual([
      {
        itemCode: 'item_a',
        locationCode: 'LOC-A',
        here: { value: '10.000000', unit: 'KGM' },
        there: { value: '9.500000', unit: 'KGM' },
        difference: { value: '0.500000', unit: 'KGM' },
        result: 'mismatched',
      },
      expect.objectContaining({ itemCode: 'item_here', there: null, result: 'only_here' }),
      expect.objectContaining({ itemCode: 'item_moved', result: 'in_flight' }),
      expect.objectContaining({ itemCode: 'item_there', here: null, result: 'only_there' }),
    ]);
  });

  it('#499 TC3 a change in the ten minutes before the file was read is in flight', async () => {
    await storeFile([
      { itemCode: 'item_a', quantityValue: '5' },
      { itemCode: 'item_b', quantityValue: '5' },
    ]);
    const port = stockPort([
      total('item_a', '0', { lastChangedAt: minutesBeforeFile(9) }),
      total('item_b', '4', { lastChangedAt: minutesBeforeFile(11) }),
    ]);

    const { checkId } = await run(runStockCheckCommand(port), {
      commandId: uuidv7(),
      connectionId,
    });

    expect((await readStockCheck(reader(), checkId)).rows).toMatchObject([
      { itemCode: 'item_a', result: 'in_flight' },
      { itemCode: 'item_b', result: 'mismatched' },
    ]);
    expect(port.asked).toEqual([
      { branchId: branchOf(home()), zeroTotalsChangedAfter: minutesBeforeFile(10) },
    ]);
  });

  it.each([
    {
      name: 'stock below zero here',
      here: total('item_a', '-1'),
      row: { here: { value: '-1.000000' }, difference: { value: '-10.500000' } },
    },
    {
      name: 'a location long empty here',
      here: total('item_a', '0'),
      row: { here: null, difference: null, result: 'only_there' },
    },
    {
      name: 'a unit that differs only in case',
      here: total('item_a', '10', { quantity: { value: '10', unit: 'kgm' } }),
      row: { there: { value: '9.500000', unit: 'kgm' }, difference: { value: '0.500000' } },
    },
    {
      name: 'another unit',
      here: total('item_a', '10', { quantity: { value: '10', unit: 'MTR' } }),
      row: { difference: null, result: 'unit_differs' },
    },
  ])('#499 TC3 stores $name', async ({ here, row }) => {
    await storeFile([{ itemCode: 'item_a', quantityValue: '9.5' }]);

    expect((await storedCheck([here])).rows).toMatchObject([row]);
  });

  it('#499 TC3 compares the file that was imported last', async () => {
    const latest = await storeFile([], new Date(savedAt.getTime() + MINUTE_MS));
    await storeFile([]);

    expect((await storedCheck([])).snapshot.id).toBe(latest);
  });

  it('#499 TC3 stores a finished run', async () => {
    await storeFile([]);
    const { checkId } = await check([]);

    const { checkedAt } = await readStockCheck(reader(), checkId);
    const runs = await inserting((tx) =>
      tx.select().from(runTable).where(eq(runTable.connectionId, connectionId)),
    );
    expect(runs).toMatchObject([
      { kind: 'stock_check', finishedAt: new Date(checkedAt), leaseUntil: null },
    ]);
  });

  it('#499 TC3 audits which stock file it compared', async () => {
    const snapshotId = await storeFile([]);
    const { checkId } = await check([]);

    expect(await auditedChanges(checkId)).toEqual(
      expect.arrayContaining([{ field: 'snapshot_id', before: null, after: snapshotId }]),
    );
  });

  it('#499 TC3 a second check leaves the first as it was', async () => {
    await storeFile([{ itemCode: 'item_a', quantityValue: '9.5' }]);
    const first = await storedCheck([total('item_a', '10')]);

    await check([total('item_a', '9.5')]);

    expect(await readStockCheck(reader(), first.checkId)).toEqual(first);
  });

  it('#499 TC3 the latest check is the one that ran last', async () => {
    await storeFile([]);
    await check([]);
    const { checkId } = await check([]);

    expect(await readLatestStockCheck(reader(), connectionId)).toMatchObject({ checkId });
  });

  // Needs a UTF-8 locale, as the database image has: with the locale C the two codes stay apart.
  it('#499 TC3 names a code that only the database reads as the same as one here', async () => {
    await storeFile([{ itemCode: '\u0130TEM-1', quantityValue: '5' }]);

    expect(await refusalOf(check([total('ITEM-1', '5')]))).toMatchObject({
      code: 'stock_snapshot_row_repeated',
    });
  });

  it('#499 TC3 a repeated command answers the same check', async () => {
    await storeFile([]);
    const command = { commandId: uuidv7(), connectionId };
    const first = await run(runStockCheckCommand(stockPort([])), command);

    expect(await run(runStockCheckCommand(stockPort([])), command)).toEqual(first);
  });

  it('#499 TC4 refuses a connection without a stock file', async () => {
    expect(await refusalOf(check([]))).toMatchObject({ code: 'stock_snapshot_missing' });
    expect(await readLatestStockCheck(reader(), connectionId)).toBeNull();
  });

  it('#499 TC4 refuses a connection of another branch', async () => {
    const other = await connectBranch({ name: 'Connection B' }, branchOf(home(), 1));
    const [user] = home().users.branch;
    const command = { commandId: uuidv7(), connectionId: other.connectionId };

    expect(
      await refusalOf(run(runStockCheckCommand(stockPort([])), command, { user })),
    ).toMatchObject({ code: 'connection_not_found' });
    expect(await refusalOf(readLatestStockCheck(reader(user), other.connectionId))).toMatchObject({
      code: 'connection_not_found',
    });
  });

  it.each([
    {
      name: "a person's check",
      command: runStockCheckCommand,
      key: 'integration.reconciliation.save',
      otherKey: 'integration.stock-check.save',
      trigger: 'person',
    },
    {
      name: 'the daily check',
      command: scheduledStockCheckCommand,
      key: 'integration.stock-check.save',
      otherKey: 'integration.reconciliation.save',
      trigger: 'scheduled',
    },
  ])('#499 TC5 $name runs only under its own key', async ({ command, key, otherKey, trigger }) => {
    await storeFile([]);
    const runWith = (granted: string) =>
      run(command(stockPort([])), { commandId: uuidv7(), connectionId }, { granted: [granted] });

    await expect(runWith(otherKey)).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
    const { checkId } = await runWith(key);
    expect((await readStockCheck(reader(), checkId)).trigger).toBe(trigger);
  });

  it('#499 TC5 a connection is due with a file and no check in the last day', async () => {
    await connectBranch({ name: 'Connection without a file' }, branchOf(home(), 1));
    await storeFile([]);
    const dueAt = (instant: Date) => readConnectionsDueForStockCheck(reader(), instant);
    expect(await dueAt(new Date())).toEqual([connectionId]);

    const { checkId } = await check([]);

    const checkedAt = new Date((await readStockCheck(reader(), checkId)).checkedAt);
    const dayLater = new Date(checkedAt.getTime() + 24 * 60 * MINUTE_MS);
    expect(await dueAt(new Date(dayLater.getTime() - 1))).toEqual([]);
    expect(await dueAt(dayLater)).toEqual([connectionId]);
  });

  it('#499 TC6 takes the same number of statements for 3 and for 300 rows', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    await storeFile([]);
    const statementsFor = async (count: number) => {
      const totals = Array.from({ length: count }, (_, index) => total(`item_${index}`, '1'));
      counting.reset();
      const { checkId } = await check(totals, { db: counting.db });
      await readStockCheck({ ...reader(), db: counting.db }, checkId);
      return counting.statements();
    };

    const few = await statementsFor(3);
    expect(await statementsFor(300)).toBe(few);
    await counting.end();
  });
});
