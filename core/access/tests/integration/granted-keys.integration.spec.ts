import { withAuditedTransaction } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { Client } from 'pg';
import { bootstrapOwnersOf, grantedKeysOf, usersHoldingPermissionAtBranch } from '../../index';

const database = useTestDatabase();

describe('grantedKeysOf and bootstrapOwnersOf', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('returns the keys of an active role and finds the corporate owner', async () => {
    const home = database.fixture.tenants[0];
    if (!home) {
      throw new Error('the fixture needs a tenant');
    }
    const away = database.fixture.tenants[1];
    if (!away) {
      throw new Error('the fixture needs a second tenant');
    }
    const userId = uuidv7();
    const roleId = uuidv7();
    const keys = ['master-data.item.save', 'inventory.location.save'] as const;
    await insertOwnerRole({ tenantId: home.id, userId, roleId, keys });

    const granted = await readAs(home.users.corporate, (tx) => grantedKeysOf(tx, userId));
    expect([...granted].sort()).toEqual([...keys].sort());

    const owners = await readAs(home.users.corporate, (tx) => bootstrapOwnersOf(tx));
    expect(owners).toEqual([{ tenantId: home.id, userId }]);

    const hidden = await readAs(away.users.corporate, (tx) => grantedKeysOf(tx, userId));
    expect([...hidden]).toEqual([]);
  });
});

describe('usersHoldingPermissionAtBranch (PUSH-T04a)', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('PUSH-T04a TC1 PUSH-T04e TC2 finds the active holders whose assignment covers the branch, each once, and no unit holder when no unit is above it', async () => {
    const home = database.fixture.tenants[0];
    const away = database.fixture.tenants[1];
    if (!home || !away) {
      throw new Error('the fixture needs two tenants');
    }
    const key = 'gate.check-in.save';
    const branchId = uuidv7();
    const companyId = uuidv7();
    const unitId = uuidv7();
    const place = { branchId, companyId, unitIds: [] };
    const holder = (code: string, scope: Scope, keys: readonly string[] = [key]) =>
      insertHolder({ tenantId: home.id, code, scope, keys });

    const atBranch = await holder('B-1', { level: 'branch', branchId });
    const atCompany = await holder('C-1', { level: 'company', companyId });
    // Without the units above the branch, a unit assignment does not count.
    await holder('U-1', { level: 'unit', unitId });
    const corporate = await holder('T-1', { level: 'corporate' });
    await holder('B-2', { level: 'branch', branchId: uuidv7() });
    await holder('B-3', { level: 'branch', branchId }, ['inventory.location.save']);
    const inactive = await holder('B-4', { level: 'branch', branchId });
    await adminSql('update access.app_user set active = false where id = $1', [inactive]);
    await insertHolder({
      tenantId: away.id,
      code: 'X-1',
      scope: { level: 'corporate' },
      keys: [key],
    });

    const holders = await readAs(home.users.corporate, (tx) =>
      usersHoldingPermissionAtBranch(tx, key, place),
    );

    expect(holders).toEqual([atBranch, atCompany, corporate].sort());
  });

  it('PUSH-T04e TC1 finds the active holders assigned at an org unit the branch sits under', async () => {
    const home = database.fixture.tenants[0];
    if (!home) {
      throw new Error('the fixture needs a tenant');
    }
    const key = 'gate.check-in.save';
    const regionId = uuidv7();
    const zoneId = uuidv7();
    const place = { branchId: uuidv7(), companyId: uuidv7(), unitIds: [zoneId, regionId] };
    const holder = (code: string, unitId: string) =>
      insertHolder({ tenantId: home.id, code, scope: { level: 'unit', unitId }, keys: [key] });

    const inRegion = await holder('U-1', regionId);
    const inZone = await holder('U-2', zoneId);
    await holder('U-3', uuidv7());
    const inactive = await holder('U-4', regionId);
    await adminSql('update access.app_user set active = false where id = $1', [inactive]);

    const holders = await readAs(home.users.corporate, (tx) =>
      usersHoldingPermissionAtBranch(tx, key, place),
    );

    expect(holders).toEqual([inRegion, inZone].sort());
  });
});

type Scope =
  | { readonly level: 'corporate' }
  | { readonly level: 'branch'; readonly branchId: string }
  | { readonly level: 'company'; readonly companyId: string }
  | { readonly level: 'unit'; readonly unitId: string };

/** One active person with one role that grants the keys, assigned at the scope. */
async function insertHolder({
  tenantId,
  code,
  scope,
  keys,
}: {
  readonly tenantId: string;
  readonly code: string;
  readonly scope: Scope;
  readonly keys: readonly string[];
}): Promise<string> {
  const userId = uuidv7();
  const roleId = uuidv7();
  await adminSql(
    `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
       created_by, updated_by)
     values ($1, $2, $3, lower($3), $3, $1, $1)`,
    [userId, tenantId, code],
  );
  await adminSql(
    `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
     values ($1, $2, $3, $3, $4, $4)`,
    [roleId, tenantId, `role_${code.toLowerCase().replace('-', '_')}`, userId],
  );
  for (const key of keys) {
    await adminSql(
      `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $5)`,
      [uuidv7(), tenantId, roleId, key, userId],
    );
  }
  await adminSql(
    `insert into access.scope_assignment
       (id, tenant_id, user_id, role_id, level, branch_id, company_id, unit_id, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $3, $3)`,
    [
      uuidv7(),
      tenantId,
      userId,
      roleId,
      scope.level,
      scope.level === 'branch' ? scope.branchId : null,
      scope.level === 'company' ? scope.companyId : null,
      scope.level === 'unit' ? scope.unitId : null,
    ],
  );
  return userId;
}

async function insertOwnerRole({
  tenantId,
  userId,
  roleId,
  keys,
}: {
  readonly tenantId: string;
  readonly userId: string;
  readonly roleId: string;
  readonly keys: readonly string[];
}): Promise<void> {
  await adminSql(
    `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
       created_by, updated_by)
     values ($1, $2, $3, lower($3), $4, $1, $1)`,
    [userId, tenantId, 'OWN-1', 'Owner one'],
  );
  await adminSql(
    `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
     values ($1, $2, 'owner', 'Owner', $3, $3)`,
    [roleId, tenantId, userId],
  );
  for (const key of keys) {
    await adminSql(
      `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $5)`,
      [uuidv7(), tenantId, roleId, key, userId],
    );
  }
  await adminSql(
    `insert into access.scope_assignment
       (id, tenant_id, user_id, role_id, level, created_by, updated_by)
     values ($1, $2, $3, $4, 'corporate', $3, $3)`,
    [uuidv7(), tenantId, userId, roleId],
  );
}

function readAs<T>(
  user: {
    tenantId: string;
    id: string;
    assignment: VerifiedAuthContext['assignment'];
    email: string;
  },
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  const auth: VerifiedAuthContext = {
    tenantId: user.tenantId,
    userId: user.id,
    assignment: user.assignment,
  };
  return withAuditedTransaction(
    database.app,
    auth,
    database.resolver,
    { type: 'user', id: user.id, label: user.email },
    run,
  );
}

async function adminSql(text: string, values: unknown[]): Promise<void> {
  const client = new Client({ connectionString: database.adminUrl });
  await client.connect();
  try {
    await client.query(text, values);
  } finally {
    await client.end();
  }
}
