import type { z } from 'zod';
import type { AuditActor } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import type { ItemDefinitions } from '@loomtiq/contracts';
import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type FieldError,
  type WriteCaller,
} from '@loomtiq/write';
import type { ItemDefinitionTopics } from '../domain/pack';
import type { ItemChangeListeners } from './item-listeners';

/** Who is reading items or the feed. */
export interface MasterDataCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly granted: ReadonlySet<string>;
}

/** Active units by the tenant's own code, one query for all codes. Unknown codes are left out. */
type UnitsByCodes = (
  tx: AppDatabase,
  codes: readonly string[],
) => Promise<ReadonlyMap<string, { readonly id: string; readonly decimals: number }>>;

/** What an item write needs beyond the caller's session. */
export interface MasterDataWriteDeps extends MasterDataCaller {
  readonly catalogue: PermissionCatalogue;
  readonly actor: AuditActor;
  /** Active unit check; the host wires this to `@loomtiq/reference`. */
  readonly isActiveUnit: (tx: AppDatabase, unitId: string) => Promise<boolean>;
  /** Host registers each module's copy listener. Absent means none. */
  readonly listeners?: ItemChangeListeners;
  /** The pack's attributes and classes. Needed by a save that sends a value or sets a class, and by a new or activated variant of an item with a class. */
  readonly definitions?: ItemDefinitionTopics;
}

/** What the host passes once for the item routes. The caller's session comes with each request. */
export interface ItemAdminDeps extends Pick<
  MasterDataWriteDeps,
  'db' | 'resolver' | 'catalogue' | 'isActiveUnit' | 'listeners'
> {
  readonly definitions: ItemDefinitionTopics;
  /** The same definitions with their English words, for the item screens. */
  readonly definitionsView: ItemDefinitions;
  readonly unitsByCodes: UnitsByCodes;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Item administration is corporate only. */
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
  return invalidFields([{ field, message }]);
}

export function invalidFields(fields: readonly FieldError[]): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}

export async function writeCaller(deps: MasterDataWriteDeps): Promise<WriteCaller> {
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

export function readInTenant<T>(
  caller: MasterDataCaller,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withTenantTransaction(
    caller.db,
    { tenantId: caller.auth.tenantId, userId: caller.auth.userId, branchIds: [], companyIds: [] },
    run,
  );
}

/** A bad query is `WRITE-001` with the field, never a server error. */
export function parseQuery<S extends z.ZodType>(schema: S, query: unknown): z.output<S> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  return parsed['data'];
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
