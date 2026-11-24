import { usage } from '@loomtiq/entitlements';
import { assertPermission, AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import type { PlanUsageData } from '@loomtiq/contracts';
import { planView } from '../domain/permissions';
import { withAccessTransaction } from '../infra/transaction';
import type { AdminDeps, AdminPrincipal } from './admin';
import type { BusinessToday } from './business-date';

export type PlanDeps = Pick<AdminDeps, 'db' | 'catalogue' | 'resolver' | 'productKey'> & {
  readonly businessToday: BusinessToday;
};

/**
 * The tenant's plan and usage for its administrators. It only reads: a plan is changed by
 * platform operations through `applyEntitlement`, never from a tenant route.
 *
 * Expiry is judged on the user's business date: the active branch's, or the earliest across the
 * tenant's branches when none is active (`deps.businessToday`).
 */
export async function getPlanUsage(
  deps: PlanDeps,
  principal: AdminPrincipal,
  activeBranchId: string | null,
): Promise<{ data: PlanUsageData }> {
  const key = permissionKey(planView);
  const { auth, scope } = principal;
  if (!auth || !scope) {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
  assertPermission({
    catalogue: deps.catalogue,
    granted: principal.permissions,
    permission: key,
    auth,
    scope,
  });
  if (auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
  const today = await deps.businessToday(
    { db: deps.db, auth, resolver: deps.resolver },
    activeBranchId,
  );
  const plan = await withAccessTransaction(
    deps.db,
    { tenantId: auth.tenantId, userId: auth.userId },
    deps.resolver,
    (tx) => usage(tx, deps.productKey, today),
    { assignment: auth.assignment },
  );
  const kinds = [...new Set([...Object.keys(plan.limits), ...Object.keys(plan.inUse)])].sort();
  return {
    data: {
      product: plan.product,
      planCode: plan.planCode,
      state: plan.state,
      validFrom: plan.validFrom,
      validTo: plan.validTo,
      isDefault: plan.isDefault,
      // The default plan includes every feature, which a list of keys cannot name.
      features: [...plan.features],
      resources: kinds.map((kind) => ({
        kind,
        limit: plan.limits[kind] ?? null,
        inUse: plan.inUse[kind] ?? 0,
      })),
    },
  };
}
