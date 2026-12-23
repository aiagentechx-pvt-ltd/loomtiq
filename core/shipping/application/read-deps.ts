import type { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** Who is reading: reads see the branches of the caller's scope. */
export interface ShippingReader {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  /** User id to display name, for the ids asked. The host wires it: shipping keeps only the creator's id. */
  readonly personNames: (
    tx: AppDatabase,
    userIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /** Branch id to its name today, for the ids asked. The host wires it, as it does `personNames`. */
  readonly branchNames: (
    tx: AppDatabase,
    branchIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}

/** Runs a read in the caller's scope: tenant and branch rules apply to every query inside. */
export function readInScope<Result>(
  reader: ShippingReader,
  run: (tx: AppDatabase) => Promise<Result>,
): Promise<Result> {
  const { db, auth, resolver } = reader;
  return withScopedTransaction(db, auth, resolver, run);
}

/** A query that does not fit its schema is WRITE-001 naming the fields, never a server error. */
export function parseQuery<Schema extends z.ZodType>(
  schema: Schema,
  query: unknown,
): z.output<Schema> {
  const result = schema.safeParse(query);
  if (!result.success) {
    const fields = fieldsFromIssues(result.error.issues);
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields,
    });
  }
  return result.data;
}
