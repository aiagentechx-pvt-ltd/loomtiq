import type { SeededTenant, SeededUser, TestDatabase } from '@loomtiq/testing';

export function homeTenant(database: TestDatabase): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function tenantBranchId(tenant: SeededTenant, index: 0 | 1): string {
  const branch = tenant.branches[index];
  if (!branch) {
    throw new Error(`the fixture needs branch ${index}`);
  }
  return branch.id;
}

export function tenantBranchUser(tenant: SeededTenant, index: 0 | 1): SeededUser {
  const user = tenant.users.branch[index];
  if (!user) {
    throw new Error(`the fixture needs branch user ${index}`);
  }
  return user;
}
