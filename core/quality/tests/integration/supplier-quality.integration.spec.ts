import type { SupplierQuality } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { readSupplierQuality } from '../../application/read-supplier-quality';
import type { SupplierScorecard } from '../../domain/scorecard/supplier-score';
import { NO_FIGURES, type SupplierPeriodFigures } from '../../domain/supplier-period';
import { addSupplierPeriodFigures } from '../../infra/supplier-period-repository';
import { finishPorts } from './finish-fixtures';
import { branchOf, clerkReader, database, home, stampFor } from './request-fixtures';

/** Three months are October to December, and the three before are July to September. */
const TODAY = '2026-12-30';
const [ALPHA, BETA, GAMMA] = [uuidv7(), uuidv7(), uuidv7()];
const codeById = new Map([
  [ALPHA, 'S-ALPHA'],
  [BETA, 'S-BETA'],
]);

describe('the quality figures of each supplier', () => {
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(async () => {
    await database.reset();
  });

  /** Stores what a supplier's lots of one month add up to. */
  const storeMonth = (
    supplierId: string,
    month: string,
    {
      headlineMeasureCode = 'score',
      itemClass = null,
      onBranch = 0,
      ...figures
    }: Partial<SupplierPeriodFigures> & {
      headlineMeasureCode?: string | null;
      itemClass?: string | null;
      onBranch?: 0 | 1;
    },
  ) =>
    asUser(database, home().users.corporate, (tx) =>
      addSupplierPeriodFigures(tx, stampFor(home()), [
        {
          key: {
            branchId: branchOf(home(), onBranch).id,
            supplierId,
            itemClass,
            month,
            headlineMeasureCode,
          },
          added: { ...NO_FIGURES, ...figures },
        },
      ]),
    );

  const read = (query: object = {}, scorecard?: SupplierScorecard): Promise<SupplierQuality> => {
    const reader = clerkReader(counting.db);
    const ports = {
      ...reader.ports,
      ...finishPorts({ headlineMeasureCode: 'score' }),
      scorecard: () => scorecard,
      lookupSuppliers: async (_tx: unknown, ids: readonly string[]) =>
        new Map(
          ids.flatMap((id) => {
            const code = codeById.get(id);
            return code ? [[id, { id, code, name: `Name of ${code}`, active: true }] as const] : [];
          }),
        ),
    };
    return readSupplierQuality({ ...reader, ports }, query, TODAY);
  };

  it('#1798 TC1 compares two periods', async () => {
    await storeMonth(BETA, '2026-12-01', { lotsInspected: 1 });
    await storeMonth(ALPHA, '2026-12-01', {
      lotsInspected: 4,
      lotsRejected: 1,
      lotsDecided: 3,
      lotsPassedFirstTime: 2,
      lotsScored: 2,
      scoreTotal: '25.5',
    });
    await storeMonth(ALPHA, '2026-10-01', {
      itemClass: 'fabric',
      lotsInspected: 2,
      lotsDecided: 2,
      lotsPassedFirstTime: 2,
      lotsScored: 1,
      scoreTotal: '10',
    });
    await storeMonth(ALPHA, '2026-09-01', { lotsInspected: 5, lotsRejected: 2, lotsDecided: 5 });
    await storeMonth(ALPHA, '2026-06-01', { lotsInspected: 70 });

    const { suppliers, total, period, figuresStartOn, headlineMeasure } = await read();

    expect(period).toEqual({ months: 3, startsOn: '2026-10-01', previousStartsOn: '2026-07-01' });
    expect(figuresStartOn).toBe('2026-06-01');
    expect(headlineMeasure).toMatchObject({ code: 'score' });
    expect(suppliers.map(({ supplier }) => supplier.code)).toEqual(['S-ALPHA', 'S-BETA']);
    expect(suppliers[0]).toEqual({
      supplier: { id: ALPHA, code: 'S-ALPHA', name: 'Name of S-ALPHA' },
      figures: {
        current: {
          lots: { inspected: 6, rejected: 1 },
          firstPass: { passed: 4, decided: 5 },
          headline: { average: '11.833333', scoredLots: 3 },
        },
        previous: {
          lots: { inspected: 5, rejected: 2 },
          firstPass: { passed: 0, decided: 5 },
          headline: { average: null, scoredLots: 0 },
        },
      },
      score: null,
      trend: null,
    });
    expect(total.current).toMatchObject({ lots: { inspected: 7, rejected: 1 } });
    expect(total.previous.lots).toEqual({ inspected: 5, rejected: 2 });
  });

  it('#1798 TC2 averages one measure only, and counts every lot', async () => {
    await storeMonth(ALPHA, '2026-12-01', { lotsInspected: 1, lotsScored: 1, scoreTotal: '10' });
    await storeMonth(ALPHA, '2026-12-01', {
      headlineMeasureCode: 'another',
      lotsInspected: 1,
      lotsScored: 1,
      scoreTotal: '900',
    });
    expect((await read()).suppliers[0]?.figures.current).toMatchObject({
      lots: { inspected: 2 },
      headline: { average: '10.000000', scoredLots: 1 },
    });
  });

  it('#1798 TC3 reads the figures of a year in as many statements as those of a month', async () => {
    for (const month of ['2026-12-01', '2026-11-01', '2026-02-01', '2025-03-01']) {
      await storeMonth(ALPHA, month, { lotsInspected: 1 });
      await storeMonth(BETA, month, { lotsInspected: 1 });
    }
    const statementsFor = async (months: string) => {
      counting.reset();
      await read({ months });
      return counting.statements();
    };
    expect(await statementsFor('12')).toBe(await statementsFor('1'));
    expect((await read({ months: '12' })).total.previous.lots.inspected).toBe(2);
  });

  it('#1798 TC4 leaves out what it does not know', async () => {
    await storeMonth(ALPHA, '2026-03-01', { lotsInspected: 1 });
    await storeMonth(BETA, '2026-12-01', { lotsInspected: 1, onBranch: 1 });
    expect(await read()).toMatchObject({ suppliers: [], figuresStartOn: '2026-03-01' });
  });

  const byFirstPass: SupplierScorecard = {
    parts: [{ figure: 'first_pass', weight: '100' }],
    bands: [
      { from: '80', label: 'A' },
      { from: '0', label: 'B' },
    ],
    trendMargin: '5',
  };

  it('#1799 lists the best score first, then the suppliers without one', async () => {
    await storeMonth(GAMMA, '2026-12-01', { lotsInspected: 1 });
    await storeMonth(ALPHA, '2026-12-01', { lotsInspected: 2, lotsDecided: 2 });
    await storeMonth(BETA, '2026-12-01', {
      lotsInspected: 2,
      lotsDecided: 2,
      lotsPassedFirstTime: 2,
    });
    await storeMonth(BETA, '2026-09-01', { lotsInspected: 1, lotsDecided: 1 });
    // The branch has figures from before the earlier period, so a trend can be named.
    await storeMonth(GAMMA, '2026-06-01', { lotsInspected: 1 });

    const { suppliers } = await read({}, byFirstPass);

    expect(suppliers.map(({ supplier, score, trend }) => [supplier.code, score, trend])).toEqual([
      ['S-BETA', { value: '100', grade: 'A' }, 'improving'],
      ['S-ALPHA', { value: '0', grade: 'B' }, null],
      [GAMMA, null, null],
    ]);
  });

  it.each([
    ['TC1 names no trend against months that are only partly kept', '2026-08-01', null],
    ['TC2 keeps the trend when every month before is kept', '2026-07-01', 'improving'],
  ])('#2468 %s', async (_, firstMonth, trend) => {
    await storeMonth(BETA, firstMonth, { lotsInspected: 1, lotsDecided: 1 });
    await storeMonth(ALPHA, '2026-09-01', { lotsInspected: 1, lotsDecided: 1 });
    await storeMonth(ALPHA, '2026-12-01', {
      lotsInspected: 1,
      lotsDecided: 1,
      lotsPassedFirstTime: 1,
    });

    expect((await read({}, byFirstPass)).suppliers[0]).toMatchObject({
      supplier: { code: 'S-ALPHA' },
      score: { value: '100', grade: 'A' },
      trend,
    });
  });

  it('#1802 TC2 works without weights: the figures are read, and nobody has a score', async () => {
    await storeMonth(ALPHA, '2026-12-01', { lotsInspected: 1, lotsDecided: 1 });
    await storeMonth(ALPHA, '2026-09-01', { lotsInspected: 1, lotsDecided: 1 });
    expect((await read()).suppliers).toMatchObject([
      { supplier: { code: 'S-ALPHA' }, score: null, trend: null },
    ]);
  });

  it('#1798 names a supplier that nobody knows by its id', async () => {
    await storeMonth(GAMMA, '2026-12-01', { lotsInspected: 1 });
    expect((await read()).suppliers[0]?.supplier).toEqual({ id: GAMMA, code: GAMMA, name: GAMMA });
  });
});
