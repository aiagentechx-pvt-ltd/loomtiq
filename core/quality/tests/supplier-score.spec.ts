import { scoreTrendOf, supplierScoreOf, type SupplierScorecard } from '../domain';
import { NO_FIGURES, type SupplierPeriodFigures } from '../domain/supplier-period';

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
const figuresWith = (change: Partial<SupplierPeriodFigures> = {}): SupplierPeriodFigures => ({
  lotsInspected: 10,
  lotsRejected: 0,
  lotsDecided: 10,
  lotsPassedFirstTime: 10,
  lotsScored: 10,
  scoreTotal: '0',
  ...change,
});

const headlineFrom = (best: string, worst: string): SupplierScorecard => ({
  ...scorecard,
  parts: [{ figure: 'headline', weight: '100', best, worst }],
});

describe('#1799 the score of a supplier', () => {
  it('#1799 weighs the three figures into points out of 100', () => {
    const figures = figuresWith({ lotsRejected: 1, lotsPassedFirstTime: 8, scoreTotal: '50' });
    // 80% of 50, 90% of 20, and 15 of the 20 points between worst and best of 30.
    expect(supplierScoreOf(scorecard, figures)).toEqual({ value: '81', grade: 'B' });
  });

  it('#1799 TC2 scales the other weights when a part has no data, and gives no score without any', () => {
    // Half of 50 and all of 20, out of 70.
    const withoutHeadline = figuresWith({ lotsPassedFirstTime: 5, lotsScored: 0 });
    expect(supplierScoreOf(scorecard, withoutHeadline)?.value).toBe('64');

    expect(supplierScoreOf(scorecard, NO_FIGURES)).toBeNull();
  });

  it('#1799 TC3 takes the better grade on an edge', () => {
    expect(supplierScoreOf(scorecard, figuresWith({ lotsPassedFirstTime: 7 }))).toEqual({
      value: '85',
      grade: 'A',
    });
  });

  it('#1799 grades the score that is shown, not the figure before rounding', () => {
    // 20 + 30 + 50 × 0.691 = 84.55.
    const figures = figuresWith({ lotsDecided: 1000, lotsPassedFirstTime: 691 });
    expect(supplierScoreOf(scorecard, figures)).toEqual({ value: '85', grade: 'A' });
  });

  it('#1799 TC4 gives the same exact score for any order of the parts', () => {
    // A seventh of 3.5 is exactly half a point. Dividing before weighing would fall just short of it.
    const figures = figuresWith({ lotsDecided: 7, lotsPassedFirstTime: 1, scoreTotal: '200' });
    const firstPass = { figure: 'first_pass', weight: '3.5' } as const;
    const headline = { figure: 'headline', weight: '96.5', best: '0', worst: '20' } as const;
    const scoreWith = (parts: SupplierScorecard['parts']) =>
      supplierScoreOf({ ...scorecard, parts }, figures)?.value;

    expect(scoreWith([firstPass, headline])).toBe('1');
    expect(scoreWith([headline, firstPass])).toBe('1');
  });

  it('#1799 scores the exact average of the headline, not the rounded one that is shown', () => {
    // 50 × 3 ÷ 9 + 20 + 30 × (20 - 43 ÷ 9) ÷ 20 = 59.5. With 4.777778 for 43 ÷ 9 it is less.
    const figures = figuresWith({
      lotsInspected: 9,
      lotsDecided: 9,
      lotsPassedFirstTime: 3,
      lotsScored: 9,
      scoreTotal: '43',
    });
    expect(supplierScoreOf(scorecard, figures)?.value).toBe('60');
  });

  it('#1799 gives a headline figure beyond the worst nothing, and one beyond the best no extra', () => {
    const scoreOf = (scoreTotal: string) =>
      supplierScoreOf(headlineFrom('10', '20'), figuresWith({ scoreTotal }))?.value;
    expect(['350', '200', '120', '100', '-40'].map(scoreOf)).toEqual([
      '0',
      '0',
      '80',
      '100',
      '100',
    ]);
  });

  it('#1799 scores a headline where higher is better', () => {
    const figures = figuresWith({ scoreTotal: '800' });
    expect(supplierScoreOf(headlineFrom('90', '50'), figures)?.value).toBe('75');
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
