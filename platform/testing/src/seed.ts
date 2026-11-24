import type { ScopeAssignment, ScopeResolver } from '@loomtiq/tenancy';
import { OrgSchemaMissingError } from './errors';
import { orgTablesPresent, upsertOrgRows, type OrgSeedRow } from './seed.sql-escape';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SeededCompany {
  id: string;
  tenantId: string;
  code: string;
  name: string;
}

export interface SeededBranch {
  id: string;
  tenantId: string;
  companyId: string;
  code: string;
  name: string;
}

export interface SeededUser {
  id: string;
  email: string;
  name: string;
  tenantId: string;
  assignment: ScopeAssignment;
}

export interface SeededTenant {
  id: string;
  name: string;
  code: string;
  companies: readonly SeededCompany[];
  branches: readonly SeededBranch[];
  users: {
    corporate: SeededUser;
    company: readonly SeededUser[];
    branch: readonly SeededUser[];
  };
}

export interface SeedGraph {
  tenants: readonly SeededTenant[];
}

export interface OrgGraphInput {
  tenants: number;
  companiesPerTenant: number;
  branchesPerCompany: number;
  users: 'per-node';
}

type IdScope = 'test' | 'demo';

interface TenantLabel {
  name: string;
  companies: readonly string[];
  branches: readonly string[];
}

const TWO_TENANT_LABELS: readonly TenantLabel[] = [
  {
    name: 'Tenant A',
    companies: ['Company A1', 'Company A2'],
    branches: ['Branch A1', 'Branch A2'],
  },
  {
    name: 'Tenant B',
    companies: ['Company B1', 'Company B2'],
    branches: ['Branch B1', 'Branch B2'],
  },
];

const DEMO_LABELS: readonly TenantLabel[] = [
  {
    name: 'Demo Tenant',
    companies: ['Company 1', 'Company 2'],
    branches: ['Branch 1', 'Branch 2'],
  },
];

const KIND = {
  tenant: 1,
  company: 2,
  branch: 3,
  corporate: 4,
  companyUser: 5,
  branchUser: 6,
} as const;

/**
 * Stable ids for the shared fixture. Version nibble 7, variant 8.
 * Demo rows use a different prefix so they never collide with the two-tenant fixture.
 */
function scopedId(scope: IdScope, kind: number, tenant: number, index: number): string {
  const prefix = scope === 'test' ? '018f' : '019f';
  const kindHex = kind.toString(16).padStart(4, '0');
  const tenantHex = tenant.toString(16).padStart(4, '0');
  const indexHex = index.toString(16).padStart(3, '0');
  return `${prefix}${kindHex}-${tenantHex}-7${indexHex}-8000-000000000001`;
}

function codeFrom(name: string): string {
  const code = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (code.length === 0) {
    throw new Error(`Cannot make a code from ${name}.`);
  }
  return code;
}

function assertPositive(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function assertUuid(value: string, label: string): void {
  if (!UUID.test(value)) {
    throw new Error(`${label} must be a UUID.`);
  }
}

/** In-memory org graph. It does not load catalogue rows. */
export function buildOrgGraph(input: OrgGraphInput, scope: IdScope = 'test'): SeedGraph {
  if (input.users !== 'per-node') {
    throw new Error('users must be per-node.');
  }
  assertPositive(input.tenants, 'tenants');
  assertPositive(input.companiesPerTenant, 'companiesPerTenant');
  assertPositive(input.branchesPerCompany, 'branchesPerCompany');

  const tenants: SeededTenant[] = [];
  for (let tenantIndex = 1; tenantIndex <= input.tenants; tenantIndex += 1) {
    const tenantId = scopedId(scope, KIND.tenant, tenantIndex, 0);
    const companies: SeededCompany[] = [];
    for (let companyIndex = 0; companyIndex < input.companiesPerTenant; companyIndex += 1) {
      const name = `Company ${companyIndex + 1}`;
      companies.push({
        id: scopedId(scope, KIND.company, tenantIndex, companyIndex),
        tenantId,
        code: codeFrom(name),
        name,
      });
    }
    const branches: SeededBranch[] = [];
    for (let companyIndex = 0; companyIndex < companies.length; companyIndex += 1) {
      const company = companies[companyIndex];
      if (!company) {
        continue;
      }
      for (let offset = 0; offset < input.branchesPerCompany; offset += 1) {
        const branchIndex = companyIndex * input.branchesPerCompany + offset;
        const name = `Branch ${branchIndex + 1}`;
        branches.push({
          id: scopedId(scope, KIND.branch, tenantIndex, branchIndex),
          tenantId,
          companyId: company.id,
          code: codeFrom(name),
          name,
        });
      }
    }
    const tenantName = `Tenant ${tenantIndex}`;
    const corporate: SeededUser = {
      id: scopedId(scope, KIND.corporate, tenantIndex, 0),
      email: `corporate@tenant-${tenantIndex}.example`,
      name: `${tenantName} corporate`,
      tenantId,
      assignment: { level: 'corporate' },
    };
    const companyUsers = companies.map((company, companyIndex) => ({
      id: scopedId(scope, KIND.companyUser, tenantIndex, companyIndex),
      email: `company-${companyIndex + 1}@tenant-${tenantIndex}.example`,
      name: `${company.name} user`,
      tenantId,
      assignment: { level: 'company' as const, companyId: company.id },
    }));
    const branchUsers = branches.map((branch, branchIndex) => ({
      id: scopedId(scope, KIND.branchUser, tenantIndex, branchIndex),
      email: `branch-${branchIndex + 1}@tenant-${tenantIndex}.example`,
      name: `${branch.name} user`,
      tenantId,
      assignment: { level: 'branch' as const, branchId: branch.id },
    }));
    tenants.push({
      id: tenantId,
      name: tenantName,
      code: codeFrom(tenantName),
      companies,
      branches,
      users: { corporate, company: companyUsers, branch: branchUsers },
    });
  }
  return { tenants };
}

function applyLabels(graph: SeedGraph, labels: readonly TenantLabel[]): SeedGraph {
  if (graph.tenants.length !== labels.length) {
    throw new Error('Label count does not match the graph.');
  }
  return {
    tenants: graph.tenants.map((tenant, index) => {
      const label = labels[index];
      if (!label || label.companies.length !== tenant.companies.length) {
        throw new Error('Company labels do not match the graph.');
      }
      if (label.branches.length !== tenant.branches.length) {
        throw new Error('Branch labels do not match the graph.');
      }
      const tenantCode = codeFrom(label.name);
      const companies = tenant.companies.map((company, companyIndex) => {
        const name = label.companies[companyIndex] ?? company.name;
        return { ...company, name, code: codeFrom(name) };
      });
      const branches = tenant.branches.map((branch, branchIndex) => {
        const name = label.branches[branchIndex] ?? branch.name;
        return { ...branch, name, code: codeFrom(name) };
      });
      const companyUsers = tenant.users.company.map((user, companyIndex) => {
        const company = companies[companyIndex];
        return {
          ...user,
          name: `${company?.name ?? user.name} user`,
          email: `company@${company?.code ?? tenantCode}.example`,
        };
      });
      const branchUsers = tenant.users.branch.map((user, branchIndex) => {
        const branch = branches[branchIndex];
        return {
          ...user,
          name: `${branch?.name ?? user.name} user`,
          email: `branch@${branch?.code ?? tenantCode}.example`,
        };
      });
      return {
        ...tenant,
        name: label.name,
        code: tenantCode,
        companies,
        branches,
        users: {
          corporate: {
            ...tenant.users.corporate,
            name: `${label.name} corporate`,
            email: `corporate@${tenantCode}.example`,
          },
          company: companyUsers,
          branch: branchUsers,
        },
      };
    }),
  };
}

/** Two tenants, two companies each, one branch on each company, and a user on every node. */
export function twoTenantFixture(): SeedGraph {
  return applyLabels(
    buildOrgGraph({
      tenants: 2,
      companiesPerTenant: 2,
      branchesPerCompany: 1,
      users: 'per-node',
    }),
    TWO_TENANT_LABELS,
  );
}

/**
 * One demo tenant. `tenantId` is the IAM organisation id so a later sign-in
 * matches the rows. Company, branch, and user ids stay in the demo prefix.
 */
export function demoSeed(tenantId: string): SeedGraph {
  assertUuid(tenantId, 'tenantId');
  const named = applyLabels(
    buildOrgGraph(
      { tenants: 1, companiesPerTenant: 2, branchesPerCompany: 1, users: 'per-node' },
      'demo',
    ),
    DEMO_LABELS,
  );
  const tenant = named.tenants[0];
  if (!tenant) {
    throw new Error('demoSeed did not build a tenant.');
  }
  const rewrite = <T extends { tenantId: string }>(row: T): T => ({ ...row, tenantId });
  return {
    tenants: [
      {
        ...tenant,
        id: tenantId,
        companies: tenant.companies.map(rewrite),
        branches: tenant.branches.map(rewrite),
        users: {
          corporate: rewrite(tenant.users.corporate),
          company: tenant.users.company.map(rewrite),
          branch: tenant.users.branch.map(rewrite),
        },
      },
    ],
  };
}

/**
 * Same rules as platform/tenancy: branch, company, unit (nothing), or corporate, and only ids in the user's tenant.
 * Corporate is matched by name: any other level gets nothing, never every branch.
 * Runs before SET LOCAL and does not read app.* settings.
 */
export function fixtureScopeResolver(graph: SeedGraph): ScopeResolver {
  return {
    async resolve(auth) {
      const tenant = graph.tenants.find((item) => item.id === auth.tenantId);
      if (!tenant) {
        return { branchIds: [], companyIds: [] };
      }
      const assignment = auth.assignment;
      if (assignment.level === 'branch') {
        const branch = tenant.branches.find((item) => item.id === assignment.branchId);
        if (!branch || !tenant.companies.some((company) => company.id === branch.companyId)) {
          return { branchIds: [], companyIds: [] };
        }
        return { branchIds: [branch.id], companyIds: [branch.companyId] };
      }
      if (assignment.level === 'company') {
        const companyId = assignment.companyId;
        if (!tenant.companies.some((company) => company.id === companyId)) {
          return { branchIds: [], companyIds: [] };
        }
        return {
          branchIds: tenant.branches
            .filter((branch) => branch.companyId === companyId)
            .map((branch) => branch.id),
          companyIds: [companyId],
        };
      }
      if (assignment.level === 'corporate') {
        return {
          branchIds: tenant.branches.map((branch) => branch.id),
          companyIds: tenant.companies.map((company) => company.id),
        };
      }
      // The fixture graph has no org units, so a unit assignment sees nothing, as does any other level.
      return { branchIds: [], companyIds: [] };
    },
  };
}

/**
 * Write companies and branches as the migration superuser.
 * Users stay on the graph until the access module has assignment tables.
 * Throws {@link OrgSchemaMissingError} when the org module has not created the tables.
 */
export async function applyOrgSeed(adminUrl: string, graph: SeedGraph): Promise<void> {
  if (!(await orgTablesPresent(adminUrl))) {
    throw new OrgSchemaMissingError();
  }
  const companies: OrgSeedRow[] = [];
  const branches: OrgSeedRow[] = [];
  for (const tenant of graph.tenants) {
    const createdBy = tenant.users.corporate.id;
    for (const company of tenant.companies) {
      companies.push({
        id: company.id,
        tenantId: company.tenantId,
        code: company.code,
        name: company.name,
        createdBy,
      });
    }
    for (const branch of tenant.branches) {
      branches.push({
        id: branch.id,
        tenantId: branch.tenantId,
        companyId: branch.companyId,
        code: branch.code,
        name: branch.name,
        createdBy,
      });
    }
  }
  await upsertOrgRows(adminUrl, companies, branches);
}
