import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { z } from 'zod';

/** A query that does not fit its schema is WRITE-001 with the fields, never a server error. */
export function parseReadQuery<Query>(querySchema: z.ZodType<Query>, query: unknown): Query {
  const parsed = querySchema.safeParse(query);
  if (parsed.success) {
    return parsed.data;
  }
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: fieldsFromIssues(parsed.error.issues),
  });
}
