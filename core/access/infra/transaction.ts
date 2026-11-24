import type { AppDatabase } from '@loomtiq/db';
import { withAuditedTransaction, type AuditActor } from '@loomtiq/audit';
import {
  verifiedAuthOnly,
  withScopedTransaction,
  type ScopeAssignment,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';

/**
 * Reads and writes tenant-owned access rows.
 *
 * The assignment is server-side. Before grants are loaded it is corporate.
 * `request` is passed through and ignored. Branch and company ids come from the
 * scope resolver; the tenant policy does not read them. An actor opens
 * `withAuditedTransaction` for role grants and an explicit branch switch.
 */
export function withAccessTransaction<T>(
  db: AppDatabase,
  identity: { tenantId: string; userId: string },
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
  options?: {
    request?: UntrustedRequestScope;
    assignment?: ScopeAssignment;
    actor?: AuditActor;
  },
): Promise<T> {
  const request = options?.request;
  const auth: VerifiedAuthContext = verifiedAuthOnly(
    {
      tenantId: identity.tenantId,
      userId: identity.userId,
      assignment: options?.assignment ?? { level: 'corporate' },
    },
    request,
  );
  if (options?.actor) {
    return withAuditedTransaction(db, auth, resolver, options.actor, (tx) => run(tx), request);
  }
  return withScopedTransaction(db, auth, resolver, run, request);
}
