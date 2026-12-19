import { z } from 'zod';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

const uuidPattern = /^[0-9a-f-]{36}$/i;

export function refusePageToken(): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'pageToken', message: 'The page token is not valid.' }],
  });
}

/** Keyset cursor for stock pages: base64url of the last stock key id. */
export function encodeStockCursor(stockKeyId: string): string {
  return Buffer.from(stockKeyId).toString('base64url');
}

export function decodeStockCursor(token: string | undefined): string | undefined {
  if (token === undefined) {
    return undefined;
  }
  const stockKeyId = Buffer.from(token, 'base64url').toString();
  if (!uuidPattern.test(stockKeyId)) {
    return refusePageToken();
  }
  return stockKeyId;
}

/** The same keyset cursor for any list ordered by one id, such as material requests. */
export function encodeIdCursor(id: string): string {
  return encodeStockCursor(id);
}

export function decodeIdCursor(token: string | undefined): string | undefined {
  return decodeStockCursor(token);
}

export interface LedgerCursor {
  readonly postedAt: string;
  readonly lineId: string;
}

/** Keyset cursor for ledger pages: base64url JSON of postedAt and line id. */
export function encodeLedgerCursor(cursor: LedgerCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeLedgerCursor(token: string | undefined): LedgerCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(token, 'base64url').toString());
    if (typeof parsed !== 'object' || parsed === null) {
      return refusePageToken();
    }
    if (!('postedAt' in parsed) || !('lineId' in parsed)) {
      return refusePageToken();
    }
    const { postedAt, lineId } = parsed;
    if (typeof postedAt !== 'string' || typeof lineId !== 'string') {
      return refusePageToken();
    }
    if (Number.isNaN(Date.parse(postedAt)) || !uuidPattern.test(lineId)) {
      return refusePageToken();
    }
    return { postedAt, lineId };
  } catch {
    return refusePageToken();
  }
}

export interface ItemCursor {
  readonly code: string;
  readonly itemId: string;
}

/** Keyset cursor for item pages ordered by code then id: base64url JSON of both. */
export function encodeItemCursor(cursor: ItemCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeItemCursor(token: string | undefined): ItemCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(token, 'base64url').toString());
    if (typeof parsed !== 'object' || parsed === null) {
      return refusePageToken();
    }
    if (!('code' in parsed) || !('itemId' in parsed)) {
      return refusePageToken();
    }
    const { code, itemId } = parsed;
    if (typeof code !== 'string' || typeof itemId !== 'string' || !uuidPattern.test(itemId)) {
      return refusePageToken();
    }
    return { code, itemId };
  } catch {
    return refusePageToken();
  }
}

export interface LocationCursor {
  readonly path: string;
  readonly locationId: string;
}

/** Keyset cursor for location pages ordered by path then id: base64url JSON of both. */
export function encodeLocationCursor(cursor: LocationCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

const locationCursorSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(400)
    .refine((path) => !path.includes('\u0000')),
  locationId: z.uuid(),
});

export function decodeLocationCursor(token: string | undefined): LocationCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  try {
    const parsed = locationCursorSchema.safeParse(
      JSON.parse(Buffer.from(token, 'base64url').toString()),
    );
    return parsed.success ? parsed.data : refusePageToken();
  } catch {
    return refusePageToken();
  }
}

const lineNumberPattern = /^[1-9][0-9]*$/;

/** `movement_line.line_number` is an int4 column. */
const LINE_NUMBER_MAX = 2147483647;

/** Keyset cursor for the lines of one movement: base64url of the last line number. */
export function encodeLineNumberCursor(lineNumber: number): string {
  return Buffer.from(String(lineNumber)).toString('base64url');
}

export function decodeLineNumberCursor(token: string | undefined): number | undefined {
  if (token === undefined) {
    return undefined;
  }
  const text = Buffer.from(token, 'base64url').toString();
  if (!lineNumberPattern.test(text) || Number(text) > LINE_NUMBER_MAX) {
    return refusePageToken();
  }
  return Number(text);
}

export interface MovementCursor {
  readonly postedAt: string;
  readonly movementId: string;
}

/** The page writes `toISOString()`: UTC to the millisecond. Year 0000 is refused: Postgres has no year 0. */
const movementCursorSchema = z.object({
  postedAt: z.iso.datetime({ precision: 3 }).refine((instant) => !instant.startsWith('0000-')),
  movementId: z.uuid(),
});

/** Keyset cursor for movement pages: base64url JSON of the last posted instant and movement id. */
export function encodeMovementCursor(cursor: MovementCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeMovementCursor(token: string | undefined): MovementCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  try {
    const parsed = movementCursorSchema.safeParse(
      JSON.parse(Buffer.from(token, 'base64url').toString()),
    );
    if (!parsed.success) {
      return refusePageToken();
    }
    return parsed.data;
  } catch {
    return refusePageToken();
  }
}
