import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  buildOrgGraph,
  demoSeed,
  fixtureScopeResolver,
  twoTenantFixture,
  type SeedGraph,
} from '../src';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('org graph', () => {
  it('builds one tenant, three companies, and two branches on each company', () => {
    const graph = buildOrgGraph({
      tenants: 1,
      companiesPerTenant: 3,
      branchesPerCompany: 2,
      users: 'per-node',
    });
    const tenant = graph.tenants[0];
    expect(tenant?.companies).toHaveLength(3);
    expect(tenant?.branches).toHaveLength(6);
    expect(tenant?.users.company).toHaveLength(3);
    expect(tenant?.users.branch).toHaveLength(6);
    expect(tenant?.users.corporate.email).toBe('corporate@tenant-1.example');
    expect(tenant?.users.company[0]?.email).toBe('company-1@tenant-1.example');
    expect(tenant?.users.branch[0]?.email).toBe('branch-1@tenant-1.example');
    for (let companyIndex = 0; companyIndex < 3; companyIndex += 1) {
      const company = tenant?.companies[companyIndex];
      const branches = tenant?.branches.filter((branch) => branch.companyId === company?.id) ?? [];
      expect(branches).toHaveLength(2);
    }
    expect(idsOf(graph).every((id) => UUID.test(id))).toBe(true);
  });

  it('keeps the two-tenant fixture stable and named', () => {
    const first = twoTenantFixture();
    const second = twoTenantFixture();
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.tenants.map((tenant) => tenant.name)).toEqual(['Tenant A', 'Tenant B']);
    expect(first.tenants[0]?.companies.map((company) => company.name)).toEqual([
      'Company A1',
      'Company A2',
    ]);
    expect(first.tenants[0]?.branches.map((branch) => branch.name)).toEqual([
      'Branch A1',
      'Branch A2',
    ]);
    expect(first.tenants[1]?.companies.map((company) => company.name)).toEqual([
      'Company B1',
      'Company B2',
    ]);
    expect(first.tenants[1]?.branches.map((branch) => branch.name)).toEqual([
      'Branch B1',
      'Branch B2',
    ]);
    const tenantA = first.tenants[0];
    expect(tenantA?.users.corporate.email).toBe('corporate@tenant-a.example');
    expect(tenantA?.users.company[0]?.email).toBe('company@company-a1.example');
    expect(tenantA?.users.branch[0]?.email).toBe('branch@branch-a1.example');
    expect(tenantA?.users.branch[1]?.email).toBe('branch@branch-a2.example');
    expect(idsOf(first).every((id) => id.startsWith('018f') && UUID.test(id))).toBe(true);
  });

  it('retargets the demo tenant without colliding with the fixture', () => {
    const tenantId = '11111111-1111-7111-8111-111111111111';
    const demo = demoSeed(tenantId);
    const tenant = demo.tenants[0];
    expect(tenant?.id).toBe(tenantId);
    expect(tenant?.name).toBe('Demo Tenant');
    expect(tenant?.companies.map((company) => company.name)).toEqual(['Company 1', 'Company 2']);
    expect(tenant?.branches.map((branch) => branch.name)).toEqual(['Branch 1', 'Branch 2']);
    expect(tenant?.users.corporate.email).toBe('corporate@demo-tenant.example');
    expect(tenant?.users.company[0]?.email).toBe('company@company-1.example');
    expect(tenant?.users.branch[0]?.email).toBe('branch@branch-1.example');
    expect(
      tenant?.companies.every(
        (company) => company.tenantId === tenantId && company.id.startsWith('019f'),
      ),
    ).toBe(true);
    expect(tenant?.branches.every((branch) => branch.id.startsWith('019f'))).toBe(true);
    const fixtureIds = new Set(idsOf(twoTenantFixture()));
    expect(idsOf(demo).some((id) => fixtureIds.has(id))).toBe(false);
  });
});

describe('fixture scope resolver', () => {
  const graph = twoTenantFixture();
  const resolver = fixtureScopeResolver(graph);
  const tenantA = graph.tenants[0];
  const tenantB = graph.tenants[1];

  it('maps a branch user to that branch and its current company', async () => {
    const branch = tenantA?.branches[0];
    const user = tenantA?.users.branch[0];
    if (!tenantA || !branch || !user) {
      throw new Error('fixture is missing a branch user');
    }
    await expect(resolver.resolve(auth(tenantA.id, user.id, user.assignment))).resolves.toEqual({
      branchIds: [branch.id],
      companyIds: [branch.companyId],
    });
  });

  it('returns every branch on the company, and every node for corporate', async () => {
    const company = tenantA?.companies[1];
    const companyUser = tenantA?.users.company[1];
    if (!tenantA || !tenantB || !company || !companyUser) {
      throw new Error('fixture is missing Company A2');
    }
    const onCompany = tenantA.branches
      .filter((branch) => branch.companyId === company.id)
      .map((branch) => branch.id);
    await expect(
      resolver.resolve(auth(tenantA.id, companyUser.id, companyUser.assignment)),
    ).resolves.toEqual({
      branchIds: onCompany,
      companyIds: [company.id],
    });
    await expect(
      resolver.resolve(auth(tenantA.id, tenantA.users.corporate.id, { level: 'corporate' })),
    ).resolves.toEqual({
      branchIds: tenantA.branches.map((branch) => branch.id),
      companyIds: tenantA.companies.map((item) => item.id),
    });
    const head = await resolver.resolve(
      auth(tenantA.id, tenantA.users.corporate.id, { level: 'corporate' }),
    );
    const tenantBBranchIds = new Set(tenantB.branches.map((branch) => branch.id));
    const tenantBCompanyIds = new Set(tenantB.companies.map((company) => company.id));
    expect(head.branchIds.some((id) => tenantBBranchIds.has(id))).toBe(false);
    expect(head.companyIds.some((id) => tenantBCompanyIds.has(id))).toBe(false);
  });

  it('gives a unit assignment, or a level it does not know, nothing rather than every branch', async () => {
    if (!tenantA) {
      throw new Error('fixture is missing a tenant');
    }
    const unitId = '33333333-3333-7333-8333-333333333333';
    const unknown = {
      level: 'territory',
      territoryId: unitId,
    } as unknown as VerifiedAuthContext['assignment'];
    const assignments: VerifiedAuthContext['assignment'][] = [{ level: 'unit', unitId }, unknown];
    for (const assignment of assignments) {
      await expect(
        resolver.resolve(auth(tenantA.id, tenantA.users.corporate.id, assignment)),
      ).resolves.toEqual({ branchIds: [], companyIds: [] });
    }
  });

  it('returns empty lists for another tenant branch', async () => {
    const foreignBranch = tenantA?.branches[0];
    if (!tenantB || !foreignBranch) {
      throw new Error('fixture is missing a branch');
    }
    await expect(
      resolver.resolve(
        auth(tenantB.id, tenantB.users.corporate.id, {
          level: 'branch',
          branchId: foreignBranch.id,
        }),
      ),
    ).resolves.toEqual({ branchIds: [], companyIds: [] });
    await expect(
      resolver.resolve(
        auth('22222222-2222-7222-8222-222222222222', tenantB.users.corporate.id, {
          level: 'corporate',
        }),
      ),
    ).resolves.toEqual({ branchIds: [], companyIds: [] });
  });
});

function auth(
  tenantId: string,
  userId: string,
  assignment: VerifiedAuthContext['assignment'],
): VerifiedAuthContext {
  return { tenantId, userId, assignment };
}

function idsOf(graph: SeedGraph): string[] {
  return graph.tenants.flatMap((tenant) => [
    tenant.id,
    ...tenant.companies.map((company) => company.id),
    ...tenant.branches.map((branch) => branch.id),
    tenant.users.corporate.id,
    ...tenant.users.company.map((user) => user.id),
    ...tenant.users.branch.map((user) => user.id),
  ]);
}
