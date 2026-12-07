import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** A client id is kept only in this shape, so it cannot carry spaces, newlines or markup into the logs. */
const ACCEPTED_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** The client's id when it has the accepted shape, otherwise a new UUID. */
export function resolveRequestId(clientValue: string | string[] | undefined): string {
  if (typeof clientValue === 'string' && ACCEPTED_REQUEST_ID.test(clientValue)) return clientValue;
  return randomUUID();
}
