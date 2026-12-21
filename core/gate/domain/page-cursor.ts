import { z } from 'zod';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** The place after which the next page of on-site visits starts. */
export interface OnSiteCursor {
  /** An ISO instant. */
  readonly gateInAt: string;
  readonly gateVisitId: string;
}

const FIRST_VALID_YEAR = 1;
const YEAR_LENGTH = 4;

const cursorSchema = z.object({
  gateInAt: z.iso
    .datetime()
    .refine((instant) => Number(instant.slice(0, YEAR_LENGTH)) >= FIRST_VALID_YEAR)
    .refine((instant) => !Number.isNaN(Date.parse(instant))),
  gateVisitId: z.uuid(),
});

function refusePageToken(): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'pageToken', message: 'The page token is not valid.' }],
  });
}

/** Keyset cursor for on-site pages: base64url JSON of the last gate-in instant and visit id. */
export function encodeOnSiteCursor(cursor: OnSiteCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeOnSiteCursor(token: string | undefined): OnSiteCursor | undefined {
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
