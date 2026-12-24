import { fieldsFromIssues } from '@loomtiq/write';
import type { z } from 'zod';
import { invalidRequest } from './refusal';

/** The query of a read. One that does not fit is refused by its fields. */
export function parseQuery<Schema extends z.ZodType>(
  schema: Schema,
  query: unknown,
): z.output<Schema> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw invalidRequest(fieldsFromIssues(parsed.error.issues));
  }
  return parsed.data;
}
