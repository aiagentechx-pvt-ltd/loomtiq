import { z } from 'zod';
import {
  requestableItemPageSchema,
  requestableItemPaths,
  type RequestableItem,
} from '@loomtiq/contracts';

const envelopeSchema = z.object({ ['data']: requestableItemPageSchema });

/** The active items whose code or name holds the text; the first page when it is empty. */
export async function findItems(search: string): Promise<RequestableItem[]> {
  const text = search.trim();
  // The server refuses an empty search text, so none is sent.
  const query = text === '' ? '' : `?${new URLSearchParams({ search: text }).toString()}`;
  const path = `${requestableItemPaths.items}${query}`;
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`GET ${path} answered ${String(response.status)}`);
  }
  return envelopeSchema.parse(await response.json()).data.rows;
}
