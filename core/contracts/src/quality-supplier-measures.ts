import { z } from 'zod';
import { code } from './inventory-commands';
import { quantitySchema, signedDecimal } from './inventory-read';
import { count, date, id, namedRef } from './purchasing-refs';
import { firstPassSchema } from './quality-measures';
import { comparedSchema, measureMessages } from './report-period';

export const supplierQualityPaths = {
  suppliers: '/v1/quality/supplier-quality',
  trend: '/v1/quality/quality-trend',
} as const;

/** How many whole months the figures can cover. The last of them is the running month. */
export const supplierQualityMonths = [1, 3, 6, 12] as const;

export const supplierQualityLimits = {
  trendWeeks: 12,
  largestDefects: 5,
} as const;

export const supplierQualityMessages = {
  notWholeMonths: 'The figures cover 1, 3, 6 or 12 whole months.',
  notTheMonthsBefore: 'The earlier period has the same number of months, right before this one.',
  averageWithoutLots: 'There is an average exactly when a lot was scored.',
  defectsDoNotAddUp: 'The defects named and the others do not add up to all defects.',
} as const;

const MONTHS_PER_YEAR = 12;

const monthsSchema = z
  .number()
  .refine((months) => supplierQualityMonths.some((choice) => choice === months), {
    message: supplierQualityMessages.notWholeMonths,
  });

/** The first day of a calendar month. */
const monthStart = date.regex(/-01$/);

function monthNumber(startsOn: string): number {
  return Number(startsOn.slice(0, 4)) * MONTHS_PER_YEAR + Number(startsOn.slice(5, 7));
}

/** Without `months` the server takes three. */
export const supplierQualityQuerySchema = z.object({
  months: z.coerce.number().pipe(monthsSchema).default(3),
});

/** A number of whole months up to the running one, beside the same number right before them. */
const supplierQualityPeriodSchema = z
  .object({ months: monthsSchema, startsOn: monthStart, previousStartsOn: monthStart })
  .refine(
    ({ months, startsOn, previousStartsOn }) =>
      monthNumber(startsOn) - monthNumber(previousStartsOn) === months,
    { message: supplierQualityMessages.notTheMonthsBefore, path: ['previousStartsOn'] },
  );

/** The figure a standard judges a lot by, in the words of the edition's pack. */
const headlineMeasureSchema = z.object({
  code,
  label: z.string().min(1),
  decimals: z.number().int().min(0).max(6),
});

/** Incoming lots by the month of their first result; a further inspection of a lot counts no second lot. */
const lotFiguresSchema = z.object({
  lots: z
    .object({
      /** Lots with a result, and lots rejected without one. */
      inspected: count,
      /** Those of them that were rejected whole. */
      rejected: count,
    })
    .refine(({ inspected, rejected }) => rejected <= inspected, {
      message: measureMessages.partAboveWhole,
      path: ['rejected'],
    }),
  /** Of the inspected lots, those with a decision on their first round, and those that it released whole. */
  firstPass: firstPassSchema,
  headline: z
    .object({
      /** The plain mean of the lots' headline figures. Null, never 0, when no lot was scored. */
      average: signedDecimal.nullable(),
      scoredLots: count,
    })
    .refine(({ average, scoredLots }) => (average === null) === (scoredLots === 0), {
      message: supplierQualityMessages.averageWithoutLots,
      path: ['average'],
    }),
});

const qualityScoreTrends = ['improving', 'steady', 'worsening'] as const;

const supplierQualityRowSchema = z.object({
  supplier: namedRef,
  figures: comparedSchema(lotFiguresSchema),
  /** Null when the pack sets no weights, or the supplier has nothing to weigh. */
  score: z.object({ value: quantitySchema.shape.value, grade: z.string().min(1) }).nullable(),
  /** The score beside that of the period before. Null when one of the two is missing, or figures start later than that period does. */
  trend: z.enum(qualityScoreTrends).nullable(),
});

/** The suppliers of the active branch that have a lot in one of the two periods. */
export const supplierQualitySchema = z.object({
  period: supplierQualityPeriodSchema,
  /** The month of the first figure of the branch. Null when it has none. */
  figuresStartOn: monthStart.nullable(),
  /** Null when no standard of the edition names one; every average is then null too. */
  headlineMeasure: headlineMeasureSchema.nullable(),
  /** Every supplier together. */
  total: comparedSchema(lotFiguresSchema),
  /** The best score first, then those without one, by supplier code. */
  suppliers: z.array(supplierQualityRowSchema),
});

/** Without a supplier, the lots of every supplier. */
export const qualityTrendQuerySchema = supplierQualityQuerySchema.extend({
  supplierId: id.optional(),
});

const defectSharesSchema = z
  .object({
    /** Defects recorded on incoming lots and not voided. */
    total: count,
    largest: z
      .array(z.object({ code, label: z.string().min(1), defects: count }))
      .max(supplierQualityLimits.largestDefects),
    /** The defects of every other kind together. */
    other: count,
  })
  .refine(
    ({ total, largest, other }) =>
      largest.reduce((named, { defects }) => named + defects, other) === total,
    { message: supplierQualityMessages.defectsDoNotAddUp, path: ['total'] },
  );

export const qualityTrendSchema = z.object({
  headlineMeasure: headlineMeasureSchema.nullable(),
  /** Oldest first, each named by its Monday. The last is the running week. */
  weeks: z
    .array(
      z.object({
        weekStartsOn: date,
        /** Null when no lot was scored in the week. */
        average: signedDecimal.nullable(),
      }),
    )
    .length(supplierQualityLimits.trendWeeks),
  /** The limit the newest scored lot was judged against. Null when it had none. */
  limit: signedDecimal.nullable(),
  /** The defects of the months asked for. */
  defects: defectSharesSchema,
});

export type SupplierQualityQuery = z.infer<typeof supplierQualityQuerySchema>;
export type SupplierQualityPeriod = z.infer<typeof supplierQualityPeriodSchema>;
export type HeadlineMeasure = z.infer<typeof headlineMeasureSchema>;
export type LotFigures = z.infer<typeof lotFiguresSchema>;
export type SupplierQualityRow = z.infer<typeof supplierQualityRowSchema>;
export type SupplierQuality = z.infer<typeof supplierQualitySchema>;
export type QualityTrendQuery = z.infer<typeof qualityTrendQuerySchema>;
export type QualityTrend = z.infer<typeof qualityTrendSchema>;
export type QualityScoreTrend = (typeof qualityScoreTrends)[number];
