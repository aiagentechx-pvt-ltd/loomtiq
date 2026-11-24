import type { AppDatabase } from '@loomtiq/db';
import { readSessionSetting } from '@loomtiq/db';
import { findEntitlement, insertEntitlement, updateEntitlement } from '../../infra/repository';
import type { EntitlementInput } from '../domain/plan';

/**
 * Test-only: import it from `@loomtiq/entitlements/testing`, which lint keeps out of
 * production code. For tests that need a plan with limits. Writes the current tenant's entitlement directly, so
 * it is neither permission-checked nor audited. Call it inside a tenant transaction, and never
 * from product code: production plans go through `applyEntitlement`.
 */
export async function setEntitlementForTest(
  tx: AppDatabase,
  plan: Partial<EntitlementInput> & Pick<EntitlementInput, 'product'>,
): Promise<void> {
  const tenantId = await readSessionSetting(tx, 'app.tenant_id');
  const actorId = await readSessionSetting(tx, 'app.user_id');
  if (!tenantId || !actorId) {
    throw new Error('setEntitlementForTest runs inside a tenant transaction.');
  }
  const values = {
    product: plan.product,
    planCode: plan.planCode ?? 'test',
    isDefault: false,
    features: plan.features ? [...plan.features] : [],
    limits: plan.limits ?? {},
    validFrom: plan.validFrom ?? '2000-01-01',
    validTo: plan.validTo ?? null,
    state: plan.state ?? 'active',
  };
  const existing = await findEntitlement(tx, tenantId, plan.product);
  const at = new Date();
  if (existing) {
    await updateEntitlement(tx, existing.id, existing.version, {
      ...values,
      updatedBy: actorId,
      updatedAt: at,
      version: existing.version + 1,
    });
    return;
  }
  await insertEntitlement(tx, {
    ...values,
    tenantId,
    createdBy: actorId,
    createdAt: at,
    updatedBy: actorId,
    updatedAt: at,
  });
}
