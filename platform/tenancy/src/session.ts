import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import {
  assertVerifiedAuth,
  verifiedAuthOnly,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from './auth-context';
import type { ScopeResolver } from './scope-resolver';

/**
 * Opens a transaction and sets `app.tenant_id`, `app.branch_ids`, `app.company_ids`,
 * and `app.user_id` with `set_config(..., true)`. Branch and company ids come from
 * `resolver`. `request` is ignored.
 */
export async function withScopedTransaction<T>(
  db: AppDatabase,
  auth: VerifiedAuthContext,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
  request?: UntrustedRequestScope,
): Promise<T> {
  const verified = verifiedAuthOnly(auth, request);
  assertVerifiedAuth(verified);
  const scope = await resolver.resolve(verified);
  return withTenantTransaction(
    db,
    {
      tenantId: verified.tenantId,
      userId: verified.userId,
      branchIds: scope.branchIds,
      companyIds: scope.companyIds,
    },
    run,
  );
}
