import type { z } from 'zod';
import type { AuditActor } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WhereUsedRegistry,
  type WriteCaller,
} from '@loomtiq/write';

/** Who is reading. Reference data is the same for every branch of a tenant. */
export interface ReferenceCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
}

export interface ReferenceWriteDeps extends ReferenceCaller {
  readonly catalogue: PermissionCatalogue;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
  /** Providers of every module. Defaults to this module's own. */
  readonly whereUsed?: WhereUsedRegistry;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Read in the caller's tenant. Lookups and admin reads both use it. */
export function readInTenant<T>(
  caller: ReferenceCaller,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withTenantTransaction(
    caller.db,
    { tenantId: caller.auth.tenantId, userId: caller.auth.userId, branchIds: [], companyIds: [] },
    run,
  );
}

/** Administration is for a corporate assignment only. */
export function assertCorporate(auth: VerifiedAuthContext, key: string): void {
  if (auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
}

export function assertGranted(granted: ReadonlySet<string>, key: string): void {
  if (!granted.has(key)) {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
}

export function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

export async function writeCaller(deps: ReferenceWriteDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(deps.auth);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: deps.auth,
    granted: deps.granted,
    scope,
    actor: deps.actor,
  };
}

export function pageOut<T, R>(
  page: { rows: T[]; total: number },
  paging: { page: number; pageSize: number },
  map: (row: T) => R,
) {
  return {
    rows: page.rows.map(map),
    total: page.total,
    page: paging.page,
    pageSize: paging.pageSize,
  };
}

export function timestamps(row: {
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}) {
  return {
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

/** A bad query is `WRITE-001` with the field, never a server error. */
export function parseQuery<S extends z.ZodType>(schema: S, query: unknown): z.output<S> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}
