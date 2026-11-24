import type { AuditActor } from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';

/** Who is reading. The tenant and user come from the verified session. */
export interface SupportCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly catalogue: PermissionCatalogue;
  /** The keys the caller holds. */
  readonly permissions: ReadonlySet<string>;
}

/** The signed-in person, as the ticket and its history name them. */
export interface Requester {
  /** Employee code. */
  readonly code: string;
  readonly name: string;
  /** The branch the person is working in, when there is one. */
  readonly branchId: string | null;
}

/** What the server captures about the request that raised the ticket. */
export interface TicketContext {
  readonly screen: string | null;
  readonly recordRef: string | null;
  readonly requestId: string | null;
}

export interface SupportWriteDeps extends SupportCaller {
  readonly actor: AuditActor;
  readonly requester: Requester;
  readonly context?: TicketContext;
}

export async function writeCaller(deps: SupportWriteDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(deps.auth);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: deps.auth,
    granted: deps.permissions,
    scope,
    actor: deps.actor,
  };
}
