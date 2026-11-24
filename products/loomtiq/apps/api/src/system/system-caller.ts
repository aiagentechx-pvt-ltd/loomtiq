import type { AuditActor } from '@loomtiq/audit';
import { isUuid, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  assertVerifiedAuth,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';

/**
 * One reason the server acts on its own. `id` is a fixed UUID that is the
 * audit actor id for this purpose and never changes. `keys` are the internal
 * permission keys this purpose may use, and nothing else.
 */
export interface SystemPurpose {
  readonly id: string;
  readonly name: string;
  readonly keys: readonly string[];
}

/** What the api host already holds. A system caller adds nothing to it. */
export interface SystemEnv {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
}

/**
 * The parts of a write caller that do not need the resolved scope. A module
 * that takes its own deps shape (`WorkforceWriteDeps`) accepts this as it is.
 */
export interface SystemContext extends SystemEnv {
  readonly auth: VerifiedAuthContext;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
}

/**
 * Declare a purpose. It fails at once when a key is unknown or is not
 * internal, so a purpose can never hold a key a person can be granted.
 */
export function systemPurpose(
  catalogue: PermissionCatalogue,
  purpose: SystemPurpose,
): SystemPurpose {
  if (!isUuid(purpose.id)) {
    throw new Error(`System purpose "${purpose.name}" needs a UUID id.`);
  }
  for (const key of purpose.keys) {
    if (!catalogue.has(key)) {
      throw new Error(`System purpose "${purpose.name}" names the unknown key ${key}.`);
    }
    if (!catalogue.isInternal(key)) {
      throw new Error(`System purpose "${purpose.name}" may only hold internal keys, not ${key}.`);
    }
  }
  return purpose;
}

/**
 * The actor, tenant, scope and keys for server-side work in one tenant: corporate
 * scope, and only the purpose's internal keys. Never build it from a request.
 * The tenant id comes from a stored row (for example a row of the outbox).
 */
export function systemContext(
  env: SystemEnv,
  purpose: SystemPurpose,
  tenantId: string,
): SystemContext {
  const auth: VerifiedAuthContext = {
    tenantId,
    userId: purpose.id,
    assignment: { level: 'corporate' },
  };
  assertVerifiedAuth(auth);
  return {
    db: env.db,
    catalogue: env.catalogue,
    resolver: env.resolver,
    auth,
    granted: new Set(purpose.keys),
    actor: { type: 'system', id: purpose.id, label: `system: ${purpose.name}` },
  };
}

/** The same context as a write caller, for `executeWrite`. */
export async function systemWriteCaller(
  env: SystemEnv,
  purpose: SystemPurpose,
  tenantId: string,
): Promise<WriteCaller> {
  const context = systemContext(env, purpose, tenantId);
  return { ...context, scope: await env.resolver.resolve(context.auth) };
}
