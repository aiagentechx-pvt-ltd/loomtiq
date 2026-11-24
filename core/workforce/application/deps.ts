import type { AuditActor } from '@loomtiq/audit';
import { assertPermission, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import type { OrgCaller } from '@loomtiq/org';
import type { ExitPolicySource } from './exit-policy';

/** Who is reading. The tenant and the branches come from the verified session. */
export interface WorkforceCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  /** Replaces the default policy source. Tests use it. Tenant settings will replace the default. */
  readonly exitPolicy?: ExitPolicySource;
}

/** Who is writing. The same shape as an org command's caller. */
export interface WorkforceWriteDeps extends WorkforceCaller {
  readonly catalogue: PermissionCatalogue;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
}

export async function writeCaller(deps: WorkforceWriteDeps): Promise<WriteCaller> {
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

/** The caller as org's public read functions want it. */
export function orgCaller(caller: WorkforceCaller): OrgCaller {
  return { db: caller.db, auth: caller.auth, resolver: caller.resolver };
}

/**
 * Check a catalogue key before reads that must not run for a caller who may not
 * write. The write pipeline checks it again inside its transaction.
 */
export async function assertCan(deps: WorkforceWriteDeps, key: string): Promise<void> {
  const scope = await deps.resolver.resolve(deps.auth);
  assertPermission({
    catalogue: deps.catalogue,
    granted: deps.granted,
    permission: key,
    auth: deps.auth,
    scope,
  });
}
