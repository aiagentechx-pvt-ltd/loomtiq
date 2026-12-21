import { z } from 'zod';

const NUL = '\u0000';

/** Postgres rejects a NUL character in text, so a query field that reaches it must refuse one here. */
export function queryText(field: string) {
  return z
    .string()
    .refine((text) => !text.includes(NUL), `${field} must not contain a NUL character.`);
}
