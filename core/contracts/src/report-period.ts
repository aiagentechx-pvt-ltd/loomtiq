import { z } from 'zod';

/** What a report can cover. The server turns it into dates from the branch's business date. */
export const reportPeriods = ['last_30_days', 'this_week', 'quarter_to_date'] as const;

export const reportPeriodQuerySchema = z.object({ period: z.enum(reportPeriods) });

export const measureMessages = {
  partAboveWhole: 'A part cannot be larger than its whole.',
} as const;

/**
 * A figure of the period asked for, beside the same figure of the period before it. A running week or
 * quarter is compared with the same number of days from the start of the one before, not with all of it.
 */
export function comparedSchema<TFigure extends z.ZodType>(figure: TFigure) {
  return z.object({ current: figure, previous: figure });
}

export type ReportPeriod = (typeof reportPeriods)[number];
export type ReportPeriodQuery = z.infer<typeof reportPeriodQuerySchema>;
