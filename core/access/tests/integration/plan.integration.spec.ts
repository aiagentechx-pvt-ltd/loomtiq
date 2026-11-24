import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { applyEntitlement } from '@loomtiq/entitlements';
import { useTestDatabase } from '@loomtiq/testing';
import type { ScopeAssignment, ScopeResolver } from '@loomtiq/tenancy';
import type { AdminPrincipal } from '../../application/admin';
import { getPlanUsage } from '../../application/plan';
import { permissions, planView } from '../../domain/permissions';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const resolver: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};
/** The business date the host's port reports. */
const today = '2026-11-22';
const deps = (date = today, seen: (string | null)[] = []) => ({
  db: database.app,
  catalogue,
  resolver,
  productKey: PRODUCT_KEY,
  businessToday: (_caller: unknown, activeBranchId: string | null) => {
    seen.push(activeBranchId);
    return Promise.resolve(date);
  },
});

function principal(
  tenantId: string,
  granted: readonly string[] = [permissionKey(planView)],
  assignment: ScopeAssignment = { level: 'corporate' },
): AdminPrincipal {
  const userId = uuidv7();
  return {
    loginId: 'EMP-0001',
    permissions: new Set(granted),
    auth: { tenantId, userId, assignment },
    scope: { branchIds: [], companyIds: [] },
  };
}

describe('plan and usage read', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('shows the full default plan to a tenant with no plan row', async () => {
    const { data } = await getPlanUsage(deps(), principal(uuidv7()), null);
    expect(data).toEqual({
      product: PRODUCT_KEY,
      planCode: 'default',
      isDefault: true,
      features: [],
      resources: [],
      state: 'active',
      validFrom: null,
      validTo: null,
    });
  });

  it("shows the operator's plan and no other tenant's", async () => {
    const tenantId = uuidv7();
    await applyEntitlement(database.app, {
      tenantId,
      operator: { id: uuidv7(), label: 'A. Rao' },
      plan: {
        product: PRODUCT_KEY,
        planCode: 'starter',
        features: ['core', 'portals'],
        limits: { 'named-user': 50, site: 12 },
        validFrom: '2026-11-01',
        validTo: '2027-10-31',
        state: 'suspended',
      },
      today,
    });
    const { data } = await getPlanUsage(deps(), principal(tenantId), null);
    expect(data).toMatchObject({
      product: PRODUCT_KEY,
      planCode: 'starter',
      isDefault: false,
      features: ['core', 'portals'],
      resources: [
        { kind: 'named-user', limit: 50, inUse: 0 },
        { kind: 'site', limit: 12, inUse: 0 },
      ],
      validFrom: '2026-11-01',
      validTo: '2027-10-31',
      state: 'suspended',
    });
    const other = await getPlanUsage(deps(), principal(uuidv7()), null);
    expect(other.data.isDefault).toBe(true);
  });

  it('reports an active plan past its end date as expired', async () => {
    const tenantId = uuidv7();
    await applyEntitlement(database.app, {
      tenantId,
      operator: { id: uuidv7(), label: 'A. Rao' },
      plan: {
        product: PRODUCT_KEY,
        planCode: 'starter',
        features: ['core'],
        limits: {},
        validFrom: '2025-11-01',
        validTo: '2026-10-31',
        state: 'active',
      },
      today,
    });
    const { data } = await getPlanUsage(deps(), principal(tenantId), null);
    expect(data).toMatchObject({ state: 'expired', validTo: '2026-10-31', isDefault: false });
    // The port's date decides: on the last valid day the plan is still active.
    const branchId = uuidv7();
    const seen: (string | null)[] = [];
    const before = await getPlanUsage(deps('2026-10-31', seen), principal(tenantId), branchId);
    expect(before.data.state).toBe('active');
    expect(seen).toEqual([branchId]);
  });

  it('refuses a user without the view key before reading the business date', async () => {
    const seen: (string | null)[] = [];
    await expect(
      getPlanUsage(
        deps(today, seen),
        principal(uuidv7(), [permissionKey(planView).replace('plan', 'roles')]),
        null,
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(seen).toEqual([]);
  });

  it('refuses a branch-level assignment', async () => {
    const branchId = uuidv7();
    await expect(
      getPlanUsage(deps(), principal(uuidv7(), undefined, { level: 'branch', branchId }), null),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^AUTH-/) });
  });
});
