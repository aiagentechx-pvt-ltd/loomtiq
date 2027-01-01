import { z } from 'zod';
import {
  ledgerQueryDatesReversed,
  ledgerRowSchema,
  pageSize,
  pageToken,
  quantitySchema,
} from './inventory-read';
import { lotConversionDirections } from './inventory-tracking-commands';
import { queryText } from './query-text';

export const movementReadPaths = {
  movements: '/v1/inventory/movements',
  movement: '/v1/inventory/movements/{movementId}',
} as const;

const id = z.uuid();

/** What a posted movement is, as the ledger shows it for one line. */
export const movementSummarySchema = z.object({
  movementId: id,
  movementType: z.string(),
  postedAt: z.iso.datetime(),
  businessDate: z.iso.date(),
  postedBy: ledgerRowSchema.shape.postedBy,
  reasonCode: z.string().nullable(),
  sourceDocument: ledgerRowSchema.shape.sourceDocument,
  reversalOf: id.nullable(),
  lineCount: z.number().int().min(1),
});

export const movementLineSchema = z.object({
  lineId: id,
  lineNumber: z.number().int().min(1),
  item: z.object({ id, code: z.string(), name: z.string() }),
  variant: z.object({ id, code: z.string(), label: z.string() }).nullable(),
  from: ledgerRowSchema.shape.from,
  to: ledgerRowSchema.shape.to,
  /** As entered. */
  quantity: quantitySchema,
  /** In the item's base unit. */
  baseQuantity: quantitySchema,
  /** The lot's value the line was converted with (ADR-0037 D2). */
  lotConversion: z
    .object({ value: quantitySchema.shape.value, direction: z.enum(lotConversionDirections) })
    .nullable()
    // Absent on lines read before the ledger stored it, and on lines of other tiers.
    .optional(),
});

/** The lines of one movement, in pages (a movement has at most 500). */
export const movementQuerySchema = z.object({ pageSize, pageToken: pageToken.optional() });

export const movementViewSchema = movementSummarySchema.extend({
  note: z.string().nullable(),
  lines: z.array(movementLineSchema),
  nextPageToken: z.string().nullable(),
});

/** Optional filters of the movement list. A first date after the last is refused. */
export const movementListQuerySchema = z
  .object({
    movementType: queryText('movementType').min(1).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine((query) => query.from === undefined || query.to === undefined || query.from <= query.to, {
    message: ledgerQueryDatesReversed,
    path: ['from'],
  });

export const movementPageSchema = z.object({
  rows: z.array(movementSummarySchema),
  nextPageToken: z.string().nullable(),
});

export type MovementSummary = z.infer<typeof movementSummarySchema>;
export type MovementLine = z.infer<typeof movementLineSchema>;
export type MovementQuery = z.input<typeof movementQuerySchema>;
export type MovementView = z.infer<typeof movementViewSchema>;
export type MovementListQuery = z.input<typeof movementListQuerySchema>;
export type MovementPage = z.infer<typeof movementPageSchema>;
