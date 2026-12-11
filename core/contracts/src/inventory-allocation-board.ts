import { z } from 'zod';
import { pageSize, pageToken, quantitySchema } from './inventory-read';
import { count, date, id, namedRef } from './purchasing-refs';

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const allocationBoardPaths = {
  board: '/v1/inventory/allocation-board',
  summary: '/v1/inventory/allocation-board/summary',
} as const;

/** Windows are relative to the branch's business date, which the server resolves. */
export const allocationBoardWindows = ['next_7_days', 'next_14_days', 'all'] as const;

/** How much of a request line can be covered from stock and inspection. */
export const coverageKinds = [
  'allocated',
  'can_allocate',
  'waiting_on_inspection',
  'short',
] as const;

const forDocumentRef = z.object({ type: z.string(), code: z.string() });

/** The summary tiles follow the same window as the board. */
export const allocationBoardSummaryQuerySchema = z.object({
  window: z.enum(allocationBoardWindows).default('next_7_days'),
});

export const allocationBoardQuerySchema = allocationBoardSummaryQuerySchema.extend({
  pageSize,
  pageToken: pageToken.optional(),
});

/** Open request lines in the window, with coverage in the item's base unit. */
export const allocationBoardRowSchema = z.object({
  requestLineId: id,
  materialRequestId: id,
  number: z.string(),
  forDocument: forDocumentRef.nullable(),
  neededBy: date,
  item: namedRef,
  need: quantitySchema,
  allocated: quantitySchema,
  availableToAllocate: quantitySchema,
  waitingOnInspection: quantitySchema,
  gap: quantitySchema,
  coverage: z.enum(coverageKinds),
});

export const allocationBoardPageSchema = z.object({
  rows: z.array(allocationBoardRowSchema),
  nextPageToken: z.string().nullable(),
});

/**
 * Tile counts over the same branches as the board (the caller's scope), dated by the
 * active branch's business date. Counts of lines only — quantities of different items
 * are never summed.
 */
export const allocationBoardSummarySchema = z.object({
  businessDate: date,
  linesInWindow: count,
  fullyCovered: count,
  coveredAfterInspection: count,
  short: count,
});

export type AllocationBoardQuery = z.infer<typeof allocationBoardQuerySchema>;
export type AllocationBoardSummaryQuery = z.infer<typeof allocationBoardSummaryQuerySchema>;
export type AllocationBoardRow = z.infer<typeof allocationBoardRowSchema>;
export type AllocationBoardPage = z.infer<typeof allocationBoardPageSchema>;
export type AllocationBoardSummary = z.infer<typeof allocationBoardSummarySchema>;
export type CoverageKind = (typeof coverageKinds)[number];
