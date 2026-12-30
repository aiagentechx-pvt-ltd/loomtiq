import { describe, expect, it } from 'vitest';
import {
  qualityTrendQuerySchema,
  qualityTrendSchema,
  supplierQualityQuerySchema,
  supplierQualitySchema,
} from '../src';
import { supplierQualityMessages } from '../src/quality-supplier-measures';

const figures = {
  lots: { inspected: 8, rejected: 1 },
  firstPass: { passed: 6, decided: 7 },
  headline: { average: '12.6', scoredLots: 8 },
};
const noLots = {
  lots: { inspected: 0, rejected: 0 },
  firstPass: { passed: 0, decided: 0 },
  headline: { average: null, scoredLots: 0 },
};
const row = {
  supplier: { id: '0199b2a0-7c31-7abc-8def-000000000010', code: 'S-01', name: 'Northern Mills' },
  figures: { current: figures, previous: noLots },
  score: { value: '92.0', grade: 'A' },
  trend: null,
};
const period = { months: 3, startsOn: '2026-10-01', previousStartsOn: '2026-07-01' };
const answer = {
  period,
  figuresStartOn: '2026-11-01',
  headlineMeasure: { code: 'defect_score', label: 'Average defect score', decimals: 1 },
  total: { current: figures, previous: noLots },
  suppliers: [row],
};

const withFigures = (current: unknown) => ({
  ...answer,
  suppliers: [{ ...row, figures: { current, previous: noLots } }],
});
const messagesOf = (value: unknown) =>
  supplierQualitySchema.safeParse(value).error?.issues.map(({ message }) => message);

const weeks = Array.from({ length: 12 }, (_, week) => ({
  weekStartsOn: `2026-10-${String(week + 1).padStart(2, '0')}`,
  average: null,
}));
const trend = {
  headlineMeasure: null,
  weeks,
  limit: null,
  defects: { total: 9, largest: [{ code: 'hole', label: 'Hole', defects: 6 }], other: 3 },
};

describe('quality figures by supplier', () => {
  it('#1791 TC1 counts in whole months', () => {
    expect(supplierQualityQuerySchema.parse({ months: '6' })).toEqual({ months: 6 });
    expect(supplierQualityQuerySchema.parse({})).toEqual({ months: 3 });
    expect(supplierQualitySchema.parse(answer).period).toEqual(period);
  });

  it.each(['2', '1.5', '0', 'quarter'])('#1791 TC1 refuses %s months', (months) => {
    expect(supplierQualityQuerySchema.safeParse({ months }).success).toBe(false);
  });

  it('#1791 TC1 the period before has the same number of months, also over a new year', () => {
    const overNewYear = { months: 3, startsOn: '2027-02-01', previousStartsOn: '2026-11-01' };
    expect(supplierQualitySchema.safeParse({ ...answer, period: overNewYear }).success).toBe(true);
    expect(
      messagesOf({ ...answer, period: { ...period, previousStartsOn: '2026-08-01' } }),
    ).toEqual([supplierQualityMessages.notTheMonthsBefore]);
  });

  it('#1791 TC2 has no average without lots', () => {
    const parsed = supplierQualitySchema.parse(withFigures(noLots));
    expect(parsed.suppliers[0]?.figures.current.headline.average).toBeNull();
    expect(
      messagesOf(withFigures({ ...noLots, headline: { average: '0', scoredLots: 0 } })),
    ).toEqual([supplierQualityMessages.averageWithoutLots]);
  });

  it('#1791 TC3 refuses a part above its whole', () => {
    const rejectedMore = { ...figures, lots: { inspected: 1, rejected: 2 } };
    const passedMore = { ...figures, firstPass: { passed: 2, decided: 1 } };
    for (const wrong of [rejectedMore, passedMore]) {
      expect(messagesOf(withFigures(wrong))).toEqual(['A part cannot be larger than its whole.']);
    }
  });

  it('#1791 TC4 names no industry', () => {
    expect(supplierQualitySchema.parse(answer).headlineMeasure?.label).toBe('Average defect score');
    expect(JSON.stringify(Object.keys(supplierQualitySchema.shape))).not.toMatch(/point|fabric/i);
  });

  it('#1791 TC5 works without a score', () => {
    const parsed = supplierQualitySchema.parse({
      ...answer,
      headlineMeasure: null,
      suppliers: [{ ...row, score: null }],
    });
    expect(parsed.suppliers[0]?.score).toBeNull();
  });
});

describe('quality by week and by defect', () => {
  it('#1791 TC2 keeps a week without a lot empty', () => {
    expect(qualityTrendSchema.parse(trend).weeks[0]?.average).toBeNull();
  });

  it('#1791 TC3 refuses defects that do not add up', () => {
    const wrong = { ...trend, defects: { ...trend.defects, other: 4 } };
    expect(qualityTrendSchema.safeParse(wrong).error?.issues[0]?.message).toBe(
      supplierQualityMessages.defectsDoNotAddUp,
    );
  });

  it('#1791 TC1 asks for one supplier or for all', () => {
    const { id } = row.supplier;
    expect(qualityTrendQuerySchema.parse({ supplierId: id })).toEqual({
      months: 3,
      supplierId: id,
    });
    expect(qualityTrendQuerySchema.parse({ months: '1' })).toEqual({ months: 1 });
  });
});
