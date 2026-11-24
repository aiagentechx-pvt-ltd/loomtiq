import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  applyOrgSeed,
  useTestDatabase,
  type SeededBranch,
  type SeededCompany,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { orgScopeResolver } from '@loomtiq/org';
import type { EmployeeData, ExitPolicy } from '@loomtiq/contracts';
import { createEmployee, type WorkforceCaller, type WorkforceWriteDeps } from '../../application';
import { permissions } from '../../domain';

export const database = useTestDatabase();

export const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

export const allGranted = permissions.map(permissionKey);

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function away(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

export function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export function resolver(): ScopeResolver {
  return orgScopeResolver(database.app);
}

export function caller(user: SeededUser, exitPolicy?: ExitPolicy): WorkforceCaller {
  return {
    db: database.app,
    auth: authOf(user),
    resolver: resolver(),
    ...(exitPolicy ? { exitPolicy: () => Promise.resolve(exitPolicy) } : {}),
  };
}

export function deps(
  user: SeededUser,
  options: { granted?: readonly string[]; exitPolicy?: ExitPolicy; integrator?: boolean } = {},
): WorkforceWriteDeps {
  return {
    ...caller(user, options.exitPolicy),
    catalogue,
    granted: new Set(options.granted ?? allGranted),
    // The actor type is only the audit label. What lets a caller apply external events is the key.
    actor: options.integrator
      ? { type: 'integrator', id: user.id, label: 'acme-hrms' }
      : { type: 'user', id: user.id, label: user.email },
  };
}

export function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), resolver(), run);
}

export async function seedOrg(): Promise<void> {
  await database.reset();
  await applyOrgSeed(database.adminUrl, database.fixture);
}

export interface Where {
  company: SeededCompany;
  branch: SeededBranch;
  head: SeededUser;
}

/** The first company and its branch in the home tenant, and its corporate user. */
export function where(): Where {
  const tenant = home();
  const company = tenant.companies[0];
  const branch = tenant.branches.find((item) => item.companyId === company?.id);
  if (!company || !branch) {
    throw new Error('the fixture needs a company with a branch');
  }
  return { company, branch, head: tenant.users.corporate };
}

export async function hire(
  options: { code?: string; fullName?: string; exitPolicy?: ExitPolicy; place?: Where } = {},
): Promise<EmployeeData> {
  const place = options.place ?? where();
  const created = await createEmployee(deps(place.head, { exitPolicy: options.exitPolicy }), {
    code: options.code ?? '104382',
    fullName: options.fullName ?? 'Priya Nair',
    designation: 'Plant manager',
    dateOfJoining: '2024-04-01',
    workEmail: 'priya@example.com',
    mobile: '+91 98765 43210',
    companyId: place.company.id,
    homeBranchId: place.branch.id,
  });
  return created.data;
}
