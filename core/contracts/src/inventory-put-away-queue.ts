import { z } from 'zod';
import {
  inventoryReadLimits,
  pageSize,
  pageToken,
  quantitySchema,
  stockLineSchema,
} from './inventory-read';
import { count, namedRef } from './purchasing-refs';

/** Where received stock waits: free to put away, in inspection, or held by quality. */
export const putAwayBuckets = ['released', 'to_inspection', 'qc_hold'] as const;

export const putAwayQueueLimits = {
  /** Contents shown on a row; `contentsMore` counts the rest. */
  contentsMax: 3,
} as const;

const putAwaySearchHasNul = 'The search must not contain a NUL character.';

const searchSchema = z
  .string()
  .trim()
  .min(1)
  .max(inventoryReadLimits.searchLengthMax)
  .refine((text) => !text.includes('\0'), { message: putAwaySearchHasNul });

export const putAwayQueueQuerySchema = z.object({
  bucket: z.enum(putAwayBuckets),
  search: searchSchema.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

const putAwayContentSchema = z.object({
  item: namedRef,
  lot: stockLineSchema.shape.lot.unwrap().pick({ id: true, code: true }).nullable(),
  quantity: quantitySchema,
});

const putAwayRowBase = {
  rowKey: z.string().min(1),
  bucket: z.enum(putAwayBuckets),
  location: stockLineSchema.shape.location.pick({ id: true, code: true, path: true }),
  contents: z.array(putAwayContentSchema).max(putAwayQueueLimits.contentsMax),
  contentsMore: count,
  lastMovementAt: stockLineSchema.shape.lastMovementAt,
};

/** A row is one handling unit, or one stock line that sits outside any unit. */
export const putAwayQueueRowSchema = z.discriminatedUnion('kind', [
  z.object({
    ...putAwayRowBase,
    kind: z.literal('handling_unit'),
    handlingUnit: stockLineSchema.shape.handlingUnit
      .unwrap()
      .pick({ id: true, code: true, typeKey: true }),
    unitCount: count,
  }),
  z.object({
    ...putAwayRowBase,
    kind: z.literal('stock_line'),
    stockKeyId: stockLineSchema.shape.stockKeyId,
  }),
]);

export const putAwayQueuePageSchema = z.object({
  rows: z.array(putAwayQueueRowSchema),
  nextPageToken: z.string().nullable(),
  /** Rows per bucket, for the tabs. */
  counts: z.object({ released: count, to_inspection: count, qc_hold: count }),
});

export type PutAwayBucket = (typeof putAwayBuckets)[number];
export type PutAwayQueueQuery = z.infer<typeof putAwayQueueQuerySchema>;
export type PutAwayQueueRow = z.infer<typeof putAwayQueueRowSchema>;
export type PutAwayQueuePage = z.infer<typeof putAwayQueuePageSchema>;
