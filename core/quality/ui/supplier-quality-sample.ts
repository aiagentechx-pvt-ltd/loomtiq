import type { LotFigures, QualityTrend, SupplierQuality } from '@loomtiq/contracts';

/** Sample answers of the supplier quality reads, for stories and tests. */

interface SampleLots {
  inspected: number;
  rejected: number;
  passed: number;
  average: string | null;
}

/** Every lot is decided. Without an average no lot is scored. */
function lotFigures({ inspected, rejected, passed, average }: SampleLots): LotFigures {
  return {
    lots: { inspected, rejected },
    firstPass: { passed, decided: inspected },
    headline: { average, scoredLots: average === null ? 0 : inspected },
  };
}

const headlineMeasure = {
  code: 'average_defects',
  label: 'Average defects per unit',
  decimals: 1,
};

export const supplierQualitySample: SupplierQuality = {
  period: { months: 3, startsOn: '2026-10-01', previousStartsOn: '2026-07-01' },
  figuresStartOn: '2026-07-01',
  headlineMeasure,
  total: {
    current: lotFigures({ inspected: 95, rejected: 5, passed: 86, average: '12.600000' }),
    previous: lotFigures({ inspected: 88, rejected: 6, passed: 78, average: '13.500000' }),
  },
  suppliers: [
    {
      supplier: { id: '0199b2a0-7c31-7abc-8def-060000000001', code: 'SUP-01', name: 'Meridian' },
      figures: {
        current: lotFigures({ inspected: 38, rejected: 0, passed: 37, average: '8.100000' }),
        previous: lotFigures({ inspected: 35, rejected: 1, passed: 33, average: '8.900000' }),
      },
      score: { value: '92', grade: 'A' },
      trend: 'improving',
    },
    {
      supplier: { id: '0199b2a0-7c31-7abc-8def-060000000002', code: 'SUP-02', name: 'Sunrise' },
      figures: {
        current: lotFigures({ inspected: 26, rejected: 1, passed: 24, average: '11.900000' }),
        previous: lotFigures({ inspected: 25, rejected: 1, passed: 23, average: '11.800000' }),
      },
      score: { value: '81', grade: 'B' },
      trend: 'steady',
    },
    {
      supplier: { id: '0199b2a0-7c31-7abc-8def-060000000003', code: 'SUP-03', name: 'Laurel' },
      figures: {
        current: lotFigures({ inspected: 31, rejected: 4, passed: 25, average: '17.800000' }),
        previous: lotFigures({ inspected: 28, rejected: 4, passed: 22, average: null }),
      },
      score: null,
      trend: null,
    },
  ],
};

export const qualityTrendSample: QualityTrend = {
  headlineMeasure,
  weeks: [
    { weekStartsOn: '2026-10-05', average: '14.100000' },
    { weekStartsOn: '2026-10-12', average: '14.700000' },
    { weekStartsOn: '2026-10-19', average: '13.400000' },
    { weekStartsOn: '2026-10-26', average: '15.300000' },
    { weekStartsOn: '2026-11-02', average: '14.400000' },
    { weekStartsOn: '2026-11-09', average: '13.800000' },
    { weekStartsOn: '2026-11-16', average: null },
    { weekStartsOn: '2026-11-23', average: '13.900000' },
    { weekStartsOn: '2026-11-30', average: '12.800000' },
    { weekStartsOn: '2026-12-07', average: '13.300000' },
    { weekStartsOn: '2026-12-14', average: '12.500000' },
    { weekStartsOn: '2026-12-21', average: '12.600000' },
  ],
  limit: '20',
  defects: {
    total: 200,
    largest: [
      { code: 'defect_a', label: 'Defect A', defects: 62 },
      { code: 'defect_b', label: 'Defect B', defects: 38 },
      { code: 'defect_c', label: 'Defect C', defects: 30 },
      { code: 'defect_d', label: 'Defect D', defects: 24 },
      { code: 'defect_e', label: 'Defect E', defects: 20 },
    ],
    other: 26,
  },
};
