import { invalid } from '../application/deps';

/** The path names the item, so a body that names another one is refused. */
export function requireSameItemId(body: unknown, itemId: string): void {
  if (!isFields(body) || body['itemId'] === undefined) {
    return;
  }
  // An id is the same in either letter case.
  if (String(body['itemId']).toLowerCase() !== itemId.toLowerCase()) {
    throw invalid('itemId', 'The item id in the address and the body differ.');
  }
}

/** The body of a new variant, with the item that the path names. */
export function withItemId(body: unknown, itemId: string): unknown {
  requireSameItemId(body, itemId);
  return isFields(body) ? { ...body, itemId } : body;
}

function isFields(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}
