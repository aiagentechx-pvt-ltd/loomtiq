import type { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { ProductionPorts } from './ports';

/** Who reads, with the lookups the host wired. */
export interface ProductionReader {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly ports: ProductionPorts;
}

/** Runs a read in the caller's scope: the tenant's rules apply to every query inside. */
export function readInScope<Result>(
  { db, auth, resolver }: ProductionReader,
  run: (tx: AppDatabase) => Promise<Result>,
): Promise<Result> {
  return withScopedTransaction(db, auth, resolver, run);
}

/** What the request asks. Anything that does not fit is refused with the names of the fields. */
export function parseRequest<Schema extends z.ZodType>(
  schema: Schema,
  request: unknown,
): z.output<Schema> {
  const parsed = schema.safeParse(request);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}
