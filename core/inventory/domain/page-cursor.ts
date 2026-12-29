import { z } from 'zod';
import { itemMasterLimits, stockGroupings } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** The page writes `toISOString()`: UTC to the millisecond. Year 0000 is refused: Postgres has no year 0. */
const postedAtSchema = z.iso
  .datetime({ precision: 3 })
  .refine((instant) => !instant.startsWith('0000-'));

function parseCursorJson<Cursor>(schema: z.ZodType<Cursor>, token: string): Cursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(token, 'base64url').toString());
  } catch {
    return refusePageToken();
  }
  const parsed = schema.safeParse(decoded);
  return parsed.success ? parsed.data : refusePageToken();
}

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
  const parsed = z.uuid().safeParse(Buffer.from(token, 'base64url').toString());
  return parsed.success ? parsed.data : refusePageToken();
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

const ledgerCursorSchema = z.object({ postedAt: postedAtSchema, lineId: z.uuid() });

export function decodeLedgerCursor(token: string | undefined): LedgerCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  return parseCursorJson(ledgerCursorSchema, token);
}

export interface ItemCursor {
  readonly code: string;
  readonly itemId: string;
}

/** Keyset cursor for item pages ordered by code then id: base64url JSON of both. */
export function encodeItemCursor(cursor: ItemCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

const itemCursorSchema = z.object({
  code: z
    .string()
    .max(itemMasterLimits.codeLength)
    .refine((code) => !code.includes('\u0000')),
  itemId: z.uuid(),
});

export function decodeItemCursor(token: string | undefined): ItemCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  return parseCursorJson(itemCursorSchema, token);
}

export interface LocationCursor {
  readonly path: string;
  readonly locationId: string;
}

/** Keyset cursor for location pages ordered by path then id: base64url JSON of both. */
export function encodeLocationCursor(cursor: LocationCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

/** The longest place path the location table stores. */
const locationPathLength = 400;

const locationCursorSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(locationPathLength)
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

const uuidLength = 36;

/**
 * The longest key a page can end on: a place path, a separator and the place's id. An item and lot
 * key holds two short codes and two ids, which is less.
 */
const stockGroupKeyLength = locationPathLength + 1 + uuidLength;

export interface StockGroupCursor {
  readonly groupBy: (typeof stockGroupings)[number];
  readonly key: string;
}

const stockGroupCursorSchema = z.object({
  groupBy: z.enum(stockGroupings),
  key: z.string().min(1).max(stockGroupKeyLength),
});

/** Keyset cursor for stock groups: base64url JSON of the grouping and the last group key. */
export function encodeStockGroupCursor(cursor: StockGroupCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeStockGroupCursor(token: string | undefined): StockGroupCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  return parseCursorJson(stockGroupCursorSchema, token);
}

export interface MovementCursor {
  readonly postedAt: string;
  readonly movementId: string;
}

const movementCursorSchema = z.object({ postedAt: postedAtSchema, movementId: z.uuid() });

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
