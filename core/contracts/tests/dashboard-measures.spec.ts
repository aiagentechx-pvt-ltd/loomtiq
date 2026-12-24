import { describe, expect, it } from 'vitest';
import {
  arrivalPackagesSchema,
  countMeasuresSchema,
  integrationBacklogSchema,
  measureMessages,
  qualityMeasuresSchema,
  receivingMeasuresSchema,
  reportPeriodQuerySchema,
  stockCountRowSchema,
  stockMeasuresSchema,
} from '../src';

const dockToStock = { medianMinutes: 1290, receiptCount: 14, waitingCount: 3 };
const noReceipts = { medianMinutes: null, receiptCount: 0, waitingCount: 0 };
const sameDay = { sameDay: 9, confirmed: 14 };
const weeks = [
  '2026-10-05',
  '2026-10-12',
  '2026-10-19',
  '2026-10-26',
  '2026-11-02',
  '2026-11-09',
  '2026-11-16',
  '2026-11-23',
  '2026-11-30',
  '2026-12-07',
  '2026-12-14',
  '2026-12-21',
].map((weekStartsOn) => ({ weekStartsOn, medianMinutes: null, receiptCount: 0 }));

const receiving = {
  dockToStock: { current: dockToStock, previous: noReceipts },
  confirmedSameDay: { current: sameDay, previous: { sameDay: 0, confirmed: 0 } },
  weeks,
};
const arrivals = { expectedNextSevenDays: 10, atGateOrUnloading: 20, receiptOpen: 30 };
const quality = {
  firstPass: { current: { passed: 4, decided: 6 }, previous: { passed: 0, decided: 0 } },
};
const stock = {
  stockLines: 10,
  heldStockLines: 3,
  packagesInInspection: 4,
  packagesAwaitingPutAway: 1,
};
const counts = {
  accuracy: {
    current: { matchedLines: 49, countedLines: 50 },
    previous: { matchedLines: 0, countedLines: 0 },
  },
};
const backlog = { pending: 3, failed: 3, olderThanOneDay: 1 };

const answers = [
  { read: 'receiving measures', schema: receivingMeasuresSchema, answer: receiving },
  { read: 'arrival packages', schema: arrivalPackagesSchema, answer: arrivals },
  { read: 'quality measures', schema: qualityMeasuresSchema, answer: quality },
  { read: 'stock measures', schema: stockMeasuresSchema, answer: stock },
  { read: 'count measures', schema: countMeasuresSchema, answer: counts },
  { read: 'integration backlog', schema: integrationBacklogSchema, answer: backlog },
];

describe('dashboard measures', () => {
  it.each(answers)('#1270 TC1 accepts the $read', ({ schema, answer }) => {
    expect(schema.parse(answer)).toEqual(answer);
  });

  const withCount = [
    {
      read: 'receiving measures',
      schema: receivingMeasuresSchema,
      answer: (count: number) => ({
        ...receiving,
        dockToStock: { current: { ...dockToStock, medianMinutes: count }, previous: noReceipts },
      }),
    },
    {
      read: 'arrival packages',
      schema: arrivalPackagesSchema,
      answer: (count: number) => ({ ...arrivals, receiptOpen: count }),
    },
    {
      read: 'quality measures',
      schema: qualityMeasuresSchema,
      answer: (count: number) => ({
        firstPass: { ...quality.firstPass, current: { passed: 0, decided: count } },
      }),
    },
    {
      read: 'stock measures',
      schema: stockMeasuresSchema,
      answer: (count: number) => ({ ...stock, packagesInInspection: count }),
    },
    {
      read: 'count measures',
      schema: countMeasuresSchema,
      answer: (count: number) => ({
        accuracy: { ...counts.accuracy, current: { matchedLines: 0, countedLines: count } },
      }),
    },
    {
      read: 'integration backlog',
      schema: integrationBacklogSchema,
      answer: (count: number) => ({ ...backlog, failed: count }),
    },
  ];

  it.each(withCount)(
    '#1270 TC1 refuses a negative or a fractional count in the $read',
    ({ schema, answer }) => {
      expect(schema.safeParse(answer(5)).success).toBe(true);
      expect(schema.safeParse(answer(-1)).success).toBe(false);
      expect(schema.safeParse(answer(2.5)).success).toBe(false);
    },
  );

  it('#1270 TC1 refuses a trend that is not twelve weeks long', () => {
    expect(receivingMeasuresSchema.safeParse({ ...receiving, weeks: weeks.slice(1) }).success).toBe(
      false,
    );
  });

  it.each([
    {
      part: 'confirmed the same day',
      schema: receivingMeasuresSchema,
      answer: {
        ...receiving,
        confirmedSameDay: { ...receiving.confirmedSameDay, current: { sameDay: 3, confirmed: 2 } },
      },
    },
    {
      part: 'passed at the first decision',
      schema: qualityMeasuresSchema,
      answer: { firstPass: { ...quality.firstPass, previous: { passed: 3, decided: 2 } } },
    },
    {
      part: 'held stock lines',
      schema: stockMeasuresSchema,
      answer: { ...stock, heldStockLines: 11 },
    },
    {
      part: 'matched count lines',
      schema: countMeasuresSchema,
      answer: {
        accuracy: { ...counts.accuracy, current: { matchedLines: 3, countedLines: 2 } },
      },
    },
    {
      part: 'documents older than a day',
      schema: integrationBacklogSchema,
      answer: { ...backlog, olderThanOneDay: 7 },
    },
  ])('#1270 TC2 refuses more $part than there are in all', ({ schema, answer }) => {
    const { error } = schema.safeParse(answer);
    expect(error?.issues.map(({ message }) => message)).toEqual([measureMessages.partAboveWhole]);
  });

  it('#1270 TC3 takes a listed period, and refuses another one or none', () => {
    expect(reportPeriodQuerySchema.parse({ period: 'this_week' })).toEqual({ period: 'this_week' });
    expect(reportPeriodQuerySchema.safeParse({ period: 'last_year' }).success).toBe(false);
    expect(reportPeriodQuerySchema.safeParse({}).success).toBe(false);
  });

  it('#1270 TC4 reads a stock count row with and without its review fields', () => {
    const row = {
      stockCountId: '0199b2a0-7c31-7abc-8def-000000000001',
      number: 'SC-00001',
      state: 'counting',
      blind: true,
      places: [],
      itemCount: 0,
      lineCount: 5,
      countedLineCount: 2,
      openedOn: '2026-12-21',
      frozenAt: '2026-12-21T09:30:00.000Z',
      openedBy: { id: '0199b2a0-7c31-7abc-8def-000000000002', name: 'Asha' },
    };
    const counting = { ...row, finishedAt: null, varianceLineCount: null };
    const inReview = {
      ...row,
      state: 'review',
      finishedAt: '2026-12-21T11:00:00.000Z',
      varianceLineCount: 1,
    };
    expect(stockCountRowSchema.parse(row)).toEqual(row);
    expect(stockCountRowSchema.parse(counting)).toEqual(counting);
    expect(stockCountRowSchema.parse(inReview)).toEqual(inReview);
  });
});
