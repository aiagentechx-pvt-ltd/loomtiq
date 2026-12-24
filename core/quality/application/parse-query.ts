import type { z } from 'zod';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** Refuses a query the contract does not allow, naming each wrong field. */
export function parseQuery<Query>(schema: z.ZodType<Query>, rawQuery: unknown): Query {
  const parsed = schema.safeParse(rawQuery);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}
