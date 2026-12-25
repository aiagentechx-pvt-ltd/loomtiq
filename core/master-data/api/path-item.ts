import { invalid } from '../application/deps';

/** The path names the item: an absent `itemId` is filled from it, and another one is refused. */
export function withItemId(body: unknown, itemId: string): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return body;
  }
  if ('itemId' in body && body.itemId !== itemId) {
    throw invalid('itemId', 'The item id in the address and the body differ.');
  }
  return { ...body, itemId };
}
