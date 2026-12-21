import { z } from 'zod';
import { inventoryReadLimits, pageSize, pageToken, quantitySchema } from './inventory-read';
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

const requestableVariantSchema = z.object({ id: z.uuid(), code: z.string(), label: z.string() });

export const requestableItemSchema = z.object({
  itemId: z.uuid(),
  code: z.string(),
  name: z.string(),
  /** The unit a request line is entered in. */
  baseUnit: quantitySchema.shape.unit,
  /** The active variants, empty when it has none. Absent when it has too many to list: a screen must say so, not offer the item without one. */
  variants: z.array(requestableVariantSchema).max(inventoryReadLimits.pageSizeMax).optional(),
  /** Whether the item is kept in handling units. */
  handlingUnitTracked: z.boolean().optional(),
});

export const requestableItemPageSchema = z.object({
  rows: z.array(requestableItemSchema),
  nextPageToken: z.string().nullable(),
});

export type RequestableItemQuery = z.infer<typeof requestableItemQuerySchema>;
export type RequestableVariant = z.infer<typeof requestableVariantSchema>;
export type RequestableItem = z.infer<typeof requestableItemSchema>;
export type RequestableItemPage = z.infer<typeof requestableItemPageSchema>;
