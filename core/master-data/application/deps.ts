import type { AuditActor } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCaller,
} from '@loomtiq/write';
import type { ItemChangeListeners } from './item-listeners';

  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
  /** Active unit check; the host wires this to `@loomtiq/reference`. */
  readonly isActiveUnit: (tx: AppDatabase, unitId: string) => Promise<boolean>;
  /** Host registers each module's copy listener. Absent means none. */
  readonly listeners?: ItemChangeListeners;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Item administration is corporate only. */
export function assertCorporate(auth: VerifiedAuthContext, key: string): void {
  if (auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
}

export function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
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
