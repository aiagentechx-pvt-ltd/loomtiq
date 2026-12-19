import { z } from 'zod';
import { ledgerRowSchema, pageSize, pageToken, quantitySchema } from './inventory-read';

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
});

/** The lines of one movement, in pages (a movement has at most 500). */
export const movementQuerySchema = z.object({ pageSize, pageToken: pageToken.optional() });

export const movementViewSchema = movementSummarySchema.extend({
  note: z.string().nullable(),
  lines: z.array(movementLineSchema),
  nextPageToken: z.string().nullable(),
});

export const movementListQuerySchema = z.object({ pageSize, pageToken: pageToken.optional() });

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
