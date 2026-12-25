import { z } from 'zod';
import { count, date, id } from './purchasing-refs';

export const worklistSummaryPaths = { summary: '/v1/quality/worklist-summary' } as const;

export const worklistSummaryMessages = {
  oldestOverdue: 'The oldest overdue request is named exactly when a request is overdue.',
} as const;

/** The figures above the worklist: the open requests of the active branch, by its business date. */
export const worklistSummarySchema = z
  .object({
    dueToday: count,
    overdue: count,
    oldestOverdue: z.object({ requestId: id, number: z.string(), dueDate: date }).nullable(),
    awaitingDecision: count,
    turnaround: z.object({
      /** From request to first decision. Null when nothing was decided in the window. */
      medianMinutes: count.nullable(),
      /** How many days back the first decisions are taken from. */
      windowDays: z.number().int().min(1),
    }),
  })
  .refine(({ overdue, oldestOverdue }) => overdue > 0 === (oldestOverdue !== null), {
    message: worklistSummaryMessages.oldestOverdue,
    path: ['oldestOverdue'],
  });

export type WorklistSummary = z.infer<typeof worklistSummarySchema>;
