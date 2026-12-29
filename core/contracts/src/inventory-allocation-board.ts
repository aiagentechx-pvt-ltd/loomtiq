import { z } from 'zod';
import { pageSize, pageToken, quantitySchema } from './inventory-read';
import { count, date, id, namedRef } from './purchasing-refs';

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const allocationBoardPaths = {
  board: '/v1/inventory/allocation-board',
  summary: '/v1/inventory/allocation-board/summary',
  holds: '/v1/inventory/allocation-board/holds',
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
  /** Null on a row read before the board named the policy. */
  policyName: z.string().nullable().default(null),
});

const person = z.object({ id, name: z.string() });

/** One open hold behind the allocation board. */
export const allocationHoldSchema = z.object({
  reservationId: id,
  materialRequestId: id,
  number: z.string(),
  item: namedRef,
  lot: z.object({ id, code: z.string() }).nullable(),
  quantity: quantitySchema,
  /** When the hold was made. How long it has stood is counted from this instant. */
  reservedAt: z.iso.datetime(),
  reservedBy: person,
});

export const allocationHoldQuerySchema = z.object({
  itemId: id.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export const allocationHoldPageSchema = z.object({
  rows: z.array(allocationHoldSchema),
  nextPageToken: z.string().nullable(),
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
export type AllocationHold = z.infer<typeof allocationHoldSchema>;
export type AllocationHoldQuery = z.infer<typeof allocationHoldQuerySchema>;
export type AllocationHoldPage = z.infer<typeof allocationHoldPageSchema>;
export type AllocationBoardPage = z.infer<typeof allocationBoardPageSchema>;
export type AllocationBoardSummary = z.infer<typeof allocationBoardSummarySchema>;
export type CoverageKind = (typeof coverageKinds)[number];
