import { z } from 'zod';
import { unitLimits } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** Lower-casing can make a code longer in some alphabets, so the bound leaves room for it. */
const CURSOR_CODE_MAX = unitLimits.code * 2;
/** Room for the code, the id and the JSON around them, encoded. */
const TOKEN_MAX = 512;

/** Where a page stopped: the last row's lower-case code, then its id. */
export interface UnitCursor {
  readonly lowerCode: string;
  readonly unitId: string;
}

const unitCursorSchema = z.object({
  lowerCode: z
    .string()
    .max(CURSOR_CODE_MAX)
    .refine((value) => !value.includes('\0')),
  unitId: z.uuid(),
});

function refusePageToken(): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'pageToken', message: 'The page token is not valid.' }],
  });
}

/** Keyset cursor for parent options ordered by lower-case code then id: base64url JSON of both. */
export function encodeUnitCursor(cursor: UnitCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeUnitCursor(token: string | undefined): UnitCursor | undefined {
  if (token === undefined) {
    return undefined;
  }
  if (token.length > TOKEN_MAX) {
    return refusePageToken();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(token, 'base64url').toString());
  } catch {
    return refusePageToken();
  }
  const checked = unitCursorSchema.safeParse(parsed);
  return checked.success ? checked.data : refusePageToken();
}
