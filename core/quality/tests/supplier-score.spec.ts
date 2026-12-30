import type { LotFigures } from '@loomtiq/contracts';
import { scoreTrendOf, supplierScoreOf, type SupplierScorecard } from '../domain';

const scorecard: SupplierScorecard = {
  parts: [
    { figure: 'first_pass', weight: '50' },
    { figure: 'accepted_lots', weight: '20' },
    { figure: 'headline', weight: '30', best: '0', worst: '20' },
  ],
  bands: [
    { from: '85', label: 'A' },
    { from: '70', label: 'B' },
    { from: '0', label: 'C' },
  ],
  trendMargin: '3',
};

/** Ten lots, all accepted at once with the best headline figure, but for what the case names. */
const figuresWith = (change: Partial<LotFigures> = {}): LotFigures => ({
  lots: { inspected: 10, rejected: 0 },
  firstPass: { passed: 10, decided: 10 },
  headline: { average: '0', scoredLots: 10 },
  ...change,
});

const noAverage = { average: null, scoredLots: 0 };
const passedOf = (passed: number, decided: number) => ({ firstPass: { passed, decided } });
const averageOf = (average: string) => ({ headline: { average, scoredLots: 10 } });

describe('#1799 the score of a supplier', () => {
  it('#1799 weighs the three figures into points out of 100', () => {
    const figures = figuresWith({
      lots: { inspected: 10, rejected: 1 },
      ...passedOf(8, 10),
      ...averageOf('5'),
    });
    // 80% of 50, 90% of 20, and 15 of the 20 points between worst and best of 30.
    expect(supplierScoreOf(scorecard, figures)).toEqual({ value: '81', grade: 'B' });
  });

  it('#1799 TC2 scales the other weights when a part has no data, and gives no score without any', () => {
    const withoutHeadline = figuresWith({ ...passedOf(5, 10), headline: noAverage });
    // Half of 50 and all of 20, out of 70.
    expect(supplierScoreOf(scorecard, withoutHeadline)?.value).toBe('64');

    const nothing = {
      lots: { inspected: 0, rejected: 0 },
      ...passedOf(0, 0),
      headline: noAverage,
    };
    expect(supplierScoreOf(scorecard, nothing)).toBeNull();
  });

  it('#1799 TC3 takes the better grade on an edge', () => {
    expect(supplierScoreOf(scorecard, figuresWith(passedOf(7, 10)))).toEqual({
      value: '85',
      grade: 'A',
    });
  });

  it('#1799 grades the score that is shown, not the figure before rounding', () => {
    // 20 + 30 + 50 × 0.691 = 84.55.
    expect(supplierScoreOf(scorecard, figuresWith(passedOf(691, 1000)))).toEqual({
      value: '85',
      grade: 'A',
    });
  });

  it('#1799 TC4 gives the same exact score for any order of the parts', () => {
    const thirds = figuresWith({
      lots: { inspected: 3, rejected: 2 },
      ...passedOf(1, 3),
      ...averageOf('2'),
    });
    const [first, second, third] = [
      { figure: 'first_pass', weight: '14.75' },
      { figure: 'accepted_lots', weight: '14.75' },
      { figure: 'headline', weight: '70.5', best: '0', worst: '20' },
    ] as const;
    const orders = [
      [first, second, third],
      [third, first, second],
      [second, third, first],
    ];
    // 29.5 ÷ 3 + 63.45 = 73.28333….
    expect(orders.map((parts) => supplierScoreOf({ ...scorecard, parts }, thirds)?.value)).toEqual([
      '73',
      '73',
      '73',
    ]);

    // A third of 1.5 is half a point: rounding each part first would lose it.
    const halfPoint = [
      { figure: 'first_pass', weight: '1.5' },
      { figure: 'headline', weight: '98.5', best: '0', worst: '20' },
    ] as const;
    const onlyThirds = { ...thirds, ...averageOf('20') };
    expect(supplierScoreOf({ ...scorecard, parts: halfPoint }, onlyThirds)?.value).toBe('1');
  });

  it('#1799 gives a headline figure beyond the worst nothing, and one beyond the best no extra', () => {
    const parts = [{ figure: 'headline', weight: '100', best: '10', worst: '20' }] as const;
    const scoreOf = (average: string) =>
      supplierScoreOf({ ...scorecard, parts }, figuresWith(averageOf(average)))?.value;
    expect(['35', '20', '12', '10', '-4'].map(scoreOf)).toEqual(['0', '0', '80', '100', '100']);
  });

  it('#1799 scores a headline where higher is better', () => {
    const parts = [{ figure: 'headline', weight: '100', best: '90', worst: '50' }] as const;
    expect(
      supplierScoreOf({ ...scorecard, parts }, figuresWith(averageOf('80.000000')))?.value,
    ).toBe('75');
  });
});

describe('#1799 the trend of a score', () => {
  const trendOf = (current: string, previous: string) =>
    scoreTrendOf(scorecard, { value: current, grade: 'A' }, { value: previous, grade: 'A' });

  it('#1799 changes when the score moved by the margin or more', () => {
    expect(trendOf('83', '80')).toBe('improving');
    expect(trendOf('77', '80')).toBe('worsening');
    expect(trendOf('82', '80')).toBe('steady');
    expect(trendOf('78', '80')).toBe('steady');
  });

  it('#1799 is left open when one of the two scores is missing', () => {
    expect(scoreTrendOf(scorecard, { value: '80', grade: 'B' }, null)).toBeNull();
    expect(scoreTrendOf(scorecard, null, { value: '80', grade: 'B' })).toBeNull();
  });
});
