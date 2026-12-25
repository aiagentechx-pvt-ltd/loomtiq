import { useTestDatabase } from '@loomtiq/testing';
import { readCountAccuracy } from '../../application/read-count-accuracy';
import { branchId, clerk, unitCodeOf, useFixtureDatabase } from './inventory-fixtures';
import { inventoryHttpRequest, measuresController } from './inventory-http-fixture';
import { seedOneLineCount } from './stock-count-fixture';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-24';
const ONE_MATCH = { matchedLines: 1, countedLines: 1 };

const activeBranch = () => ({ branchId: branchId(), businessDate: BUSINESS_DATE });

describe('count accuracy by month', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1783 TC2 leaves an empty month empty, and takes the first and last day of the others', async () => {
    await seedOneLineCount(database, { postedOn: '2026-06-30' });
    await seedOneLineCount(database, { postedOn: '2026-07-01' });
    await seedOneLineCount(database, { postedOn: '2026-07-31', counted: '4' });
    await seedOneLineCount(database, { postedOn: '2026-12-24' });

    expect(await readCountAccuracy(stockReaderOf(database, clerk()), activeBranch())).toEqual({
      months: [
        { monthStartsOn: '2026-07-01', accuracy: { matchedLines: 1, countedLines: 2 } },
        { monthStartsOn: '2026-08-01', accuracy: null },
        { monthStartsOn: '2026-09-01', accuracy: null },
        { monthStartsOn: '2026-10-01', accuracy: null },
        { monthStartsOn: '2026-11-01', accuracy: null },
        { monthStartsOn: '2026-12-01', accuracy: ONE_MATCH },
      ],
    });
  });

  it('#1783 TC2 the route gives the counts of the active branch only', async () => {
    const routes = measuresController(database, { businessDateOf: async () => BUSINESS_DATE });
    await seedOneLineCount(database, { postedOn: '2026-12-01' });
    await seedOneLineCount(database, { postedOn: '2026-12-01', onBranch: 1 });

    const { data: accuracy } = await routes.countAccuracy(inventoryHttpRequest(branchId()));

    expect(accuracy.months.at(-1)).toEqual({ monthStartsOn: '2026-12-01', accuracy: ONE_MATCH });
  });

  it('#1783 TC3 sends as many statements for many counts as for one', async () => {
    await seedOneLineCount(database, { postedOn: '2026-12-01' });
    const counting = countingReaderOf(database, clerk());
    const statementsOfRead = async () => {
      const before = counting.statements();
      await readCountAccuracy(counting.reader, activeBranch());
      return counting.statements() - before;
    };
    try {
      // The first read opens the connection, which sends statements of its own.
      await statementsOfRead();
      const forOneCount = await statementsOfRead();
      for (const postedOn of ['2026-09-01', '2026-10-01', '2026-11-01']) {
        await seedOneLineCount(database, { postedOn });
      }
      expect(await statementsOfRead()).toBe(forOneCount);
    } finally {
      await counting.end();
    }
  });
});
