import { isUuid } from './values';
import { AuditInputError } from './errors';

/** `to_char(..., 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` — microseconds, UTC. */
const OCCURRED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export interface HistoryCursor {
  readonly occurredAt: string;
  readonly id: string;
}

export function encodeHistoryCursor(occurredAt: string, id: string): string {
  return Buffer.from(`${occurredAt}\n${id}`, 'utf8').toString('base64url');
}

export function decodeHistoryCursor(cursor: string): HistoryCursor {
  let text: string;
  try {
    text = Buffer.from(cursor, 'base64url').toString('utf8');
  } catch {
    throw new AuditInputError('cursor is invalid.');
  }
  const newline = text.indexOf('\n');
  if (newline === -1) {
    throw new AuditInputError('cursor is invalid.');
  }
  const occurredAt = text.slice(0, newline);
  const id = text.slice(newline + 1);
  if (!OCCURRED_AT.test(occurredAt) || Number.isNaN(Date.parse(occurredAt)) || !isUuid(id)) {
    throw new AuditInputError('cursor is invalid.');
  }
  return { occurredAt, id };
}
