import { z } from 'zod';

const businessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** One accounting period of a financial year. */
export const financialPeriodSchema = z.object({
  id: z.string(),
  label: z.string(),
  startsOn: businessDate,
  endsOn: businessDate,
  status: z.enum(['open', 'soft_closed', 'closed']),
});

/**
 * One financial year of the company of the tab's branch. `isCurrent` marks
 * the year that holds today's business date at the branch; at most one year has it.
 */
export const financialYearSchema = z.object({
  id: z.string(),
  label: z.string(),
  startsOn: businessDate,
  endsOn: businessDate,
  state: z.enum(['open', 'closed']),
  isCurrent: z.boolean(),
  periods: z.array(financialPeriodSchema),
});

/** `GET /auth/financial-years` (inside `{ data }`), newest first. `[]` hides the year chip. */
export const financialYearListSchema = z.array(financialYearSchema);

export type FinancialPeriod = z.infer<typeof financialPeriodSchema>;
export type FinancialYear = z.infer<typeof financialYearSchema>;
