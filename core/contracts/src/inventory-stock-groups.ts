import { z } from 'zod';
import { quantitySchema, stockQuerySchema } from './inventory-read';

const id = z.uuid();

/** Groupings the stock page offers. A customer order cannot group stock yet. */
export const stockGroupings = ['item_lot', 'place'] as const;

export const stockGroupQuerySchema = stockQuerySchema.extend({
  groupBy: z.enum(stockGroupings),
});

export type StockGroupQuery = z.infer<typeof stockGroupQuerySchema>;

const itemRef = z.object({ id, code: z.string(), name: z.string() });

const quantities = z.array(quantitySchema).refine(
  (entries) => new Set(entries.map((entry) => entry.unit)).size === entries.length,
  'A group holds one quantity for each unit.',
);

const groupTotals = {
  /** One quantity for each unit of measure. Units are never added together. */
  quantities,
  stockLineCount: z.number().int().min(0),
};

export const stockGroupSchema = z.discriminatedUnion('groupBy', [
  z.object({
    groupBy: z.literal('item_lot'),
    item: itemRef,
    lot: z.object({ id, code: z.string() }).nullable(),
    ...groupTotals,
  }),
  z.object({
    groupBy: z.literal('place'),
    location: z.object({ id, code: z.string(), path: z.string() }),
    ...groupTotals,
  }),
]);

export type StockGroup = z.infer<typeof stockGroupSchema>;

export const stockGroupPageSchema = z.object({
  rows: z.array(stockGroupSchema),
  nextPageToken: z.string().nullable(),
});

export type StockGroupPage = z.infer<typeof stockGroupPageSchema>;
