import { z } from 'zod';
import { pageSize, pageToken, quantitySchema } from './inventory-read';
import { queryText } from './query-text';

export const requestableItemLimits = { searchLength: 100 } as const;

export const requestableItemPaths = { items: '/v1/inventory/items' } as const;

/** Active items a material request may ask for, by code. */
export const requestableItemQuerySchema = z.object({
  /** Part of the code or name, any case. */
  search: queryText('search').trim().min(1).max(requestableItemLimits.searchLength).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export const requestableItemSchema = z.object({
  itemId: z.uuid(),
  code: z.string(),
  name: z.string(),
  /** The unit a request line is entered in. */
  baseUnit: quantitySchema.shape.unit,
});

export const requestableItemPageSchema = z.object({
  rows: z.array(requestableItemSchema),
  nextPageToken: z.string().nullable(),
});

export type RequestableItemQuery = z.infer<typeof requestableItemQuerySchema>;
export type RequestableItem = z.infer<typeof requestableItemSchema>;
export type RequestableItemPage = z.infer<typeof requestableItemPageSchema>;
