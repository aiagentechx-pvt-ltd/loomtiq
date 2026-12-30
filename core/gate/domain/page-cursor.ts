import { z } from 'zod';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** The place after which the next page of on-site visits starts. */
export interface OnSiteCursor {
  /** An ISO instant. */
  readonly gateInAt: string;
  readonly gateVisitId: string;
}

/** The place after which the next page of stops starts. */
export interface StopCursor {
  /** An ISO instant. */
  readonly stoppedAt: string;
  readonly gateStopId: string;
}

/** The place after which the next page of the pass register starts. */
export interface PassCursor {
  /** An ISO instant. */
  readonly issuedAt: string;
  readonly gatePassId: string;
}

const FIRST_VALID_YEAR = 1;
const YEAR_LENGTH = 4;

const instant = z.iso
  .datetime()
  .refine((text) => Number(text.slice(0, YEAR_LENGTH)) >= FIRST_VALID_YEAR)
  .refine((text) => !Number.isNaN(Date.parse(text)));

const onSiteCursorSchema = z.object({ gateInAt: instant, gateVisitId: z.uuid() });
const stopCursorSchema = z.object({ stoppedAt: instant, gateStopId: z.uuid() });
const passCursorSchema = z.object({ issuedAt: instant, gatePassId: z.uuid() });

function refusePageToken(): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'pageToken', message: 'The page token is not valid.' }],
  });
}

/** Keyset cursor of a page: base64url JSON of the last row's instant and id. */
function encodeCursor(cursor: OnSiteCursor | StopCursor | PassCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor<Cursor>(
  token: string | undefined,
  cursorSchema: z.ZodType<Cursor>,
): Cursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(token, 'base64url').toString());
  } catch {
    return refusePageToken();
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success) {
    return refusePageToken();
  }
  return parsed.data;
}

export const encodeOnSiteCursor = (cursor: OnSiteCursor): string => encodeCursor(cursor);

export const decodeOnSiteCursor = (token: string | undefined): OnSiteCursor | undefined =>
  decodeCursor(token, onSiteCursorSchema);

export const encodeStopCursor = (cursor: StopCursor): string => encodeCursor(cursor);

export const decodeStopCursor = (token: string | undefined): StopCursor | undefined =>
  decodeCursor(token, stopCursorSchema);

export const encodePassCursor = (cursor: PassCursor): string => encodeCursor(cursor);

export const decodePassCursor = (token: string | undefined): PassCursor | undefined =>
  decodeCursor(token, passCursorSchema);
