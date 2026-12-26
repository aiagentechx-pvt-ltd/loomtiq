import { z } from 'zod';
import { supplierPortalErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { invalid, refuseWith } from './errors';
import type { NamedRecord, PurchasingPorts } from './ports';

/** Who is reading: reads see the branches of the caller's scope. */
export interface PurchasingReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly ports: PurchasingPorts;
  /** The supplier the signed-in user acts for; absent or null for our staff. */
  readonly partyId?: string | null;
  /** The caller's active branch; the board and the summary are worked out at its business date. */
  readonly activeBranchId: string | null;
  /** The host's source of a branch's business date. Without it, the board and the summary are refused. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
  /** The host's clock. Without it, the waiting status is refused. */
  readonly now?: () => Date;
}

export function readInScope<T>(
  caller: PurchasingReadCaller,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, run);
}

/** The supplier the caller acts for; our own staff are refused with `not_a_supplier_user`. */
export function supplierOf(caller: PurchasingReadCaller): string {
  if (!caller.partyId) {
    return refuseWith(
      supplierPortalErrors.notASupplierUser,
      'partyId',
      `user ${caller.auth.userId} has no supplier`,
    );
  }
  return caller.partyId;
}

/** A query that does not fit its schema is  with the fields, never a server error. */
export function parseQuery<S extends z.ZodType>(schema: S, query: unknown): z.output<S> {
  const result = schema.safeParse(query);
  if (result.success) {
    return result.data;
  }
  const message = writeErrorMessage(WriteErrorCode.invalid);
  throw new WriteError(WriteErrorCode.invalid, message, {
    fields: fieldsFromIssues(result.error.issues),
  });
}

/** The `{ id, code, name }` a screen shows for another module's record. */
export function named(records: ReadonlyMap<string, NamedRecord>, id: string) {
  const record = records.get(id);
  if (!record) {
    throw new Error(`Record ${id} is not known to its module.`);
  }
  return { id: record.id, code: record.code, name: record.name };
}

/** A stored quantity as an exact decimal string without trailing zeros. */
export function quantityOf(value: string, unit: string) {
  return { value: plainString(parseDecimal(value)), unit };
}

export function encodeCursor(id: string): string {
  return Buffer.from(id).toString('base64url');
}

const cursorIdSchema = z.uuid();

export function decodeCursor(token: string | undefined): string | undefined {
  if (token === undefined) {
    return undefined;
  }
  const id = cursorIdSchema.safeParse(Buffer.from(token, 'base64url').toString());
  if (!id.success) {
    throw invalid('pageToken', 'The page token is not valid.');
  }
  return id.data;
}
