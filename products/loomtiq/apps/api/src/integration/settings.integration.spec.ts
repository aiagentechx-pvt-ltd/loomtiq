import 'reflect-metadata';
import { Client } from 'pg';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { GroupRegistry } from '@loomtiq/settings';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { orgScopeResolver } from '@loomtiq/org';
import { declaredGroups } from '../settings/groups';
import { orgHierarchy } from '../settings/org-hierarchy';
import { settingsPermissions } from '../settings/permissions';
import { SettingsController } from '../settings/settings.controller';
import type { SettingsHost } from '../settings/signed-in';

const database = useTestDatabase();

/** The levels between a company and a branch, each filled by a hidden default unit. */
const filler = ['division', 'region_zone', 'region', 'zone'] as const;

function request(user: SeededUser) {
  const auth: VerifiedAuthContext = {
    tenantId: user.tenantId,
    userId: user.id,
    assignment: user.assignment,
  };
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(['master-data.settings.view', 'master-data.settings.edit']),
      auth,
    },
  };
}

async function sql(text: string, values: unknown[]): Promise<void> {
  const client = new Client({ connectionString: database.adminUrl });
  await client.connect();
  try {
    await client.query(text, values);
  } finally {
    await client.end();
  }
}

/** Company unit, four hidden default levels, then the branch unit, linked from the start of 2026. */
async function seedUnits(tenantId: string, companyId: string, branchId: string, actor: string) {
  const insertUnit = (id: string, level: string, hidden: boolean, parent: string | null) =>
    sql(
      `insert into org.unit (id, tenant_id, created_by, updated_by, level, hidden, active_from, default_for)
       values ($1, $2, $3, $3, $4, $5, '2026-01-01', $6)`,
      [id, tenantId, actor, level, hidden, parent],
    );
  const link = (child: string, childLevel: string, parent: string, parentLevel: string) =>
    sql(
      `insert into org.unit_link (id, tenant_id, created_by, updated_by, child_id, child_level, parent_id, parent_level, valid_from)
       values ($1, $2, $3, $3, $4, $5, $6, $7, '2026-01-01')`,
      [uuidv7(), tenantId, actor, child, childLevel, parent, parentLevel],
    );
  await insertUnit(companyId, 'company', false, null);
  let parentId = companyId;
  let parentLevel = 'company';
  for (const level of filler) {
    const id = uuidv7();
    await insertUnit(id, level, true, parentId);
    await link(id, level, parentId, parentLevel);
    parentId = id;
    parentLevel = level;
  }
  await insertUnit(branchId, 'branch', false, null);
  await link(branchId, 'branch', parentId, parentLevel);
}

describe('settings API over the real organisation', () => {
  let controller: SettingsController;
  let corporate: SeededUser;
  let branchUser: SeededUser;
  let companyId: string;
  let branchId: string;

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    const tenant = database.fixture.tenants[0];
    const branch = tenant?.branches[0];
    const found = tenant?.users.branch.find(
      (user) => user.assignment.level === 'branch' && user.assignment.branchId === branch?.id,
    );
    if (!tenant || !branch || !found) {
      throw new Error('the fixture is missing a branch or its user');
    }
    corporate = tenant.users.corporate;
    branchUser = found;
    companyId = branch.companyId;
    branchId = branch.id;
    await seedUnits(tenant.id, companyId, branchId, corporate.id);
    const catalogue = new PermissionCatalogue();
    catalogue.register(settingsPermissions);
    const host: SettingsHost = {
      db: database.app,
      catalogue,
      resolver: orgScopeResolver(database.app),
      settings: { registry: new GroupRegistry(declaredGroups([])), hierarchy: orgHierarchy },
    };
    controller = new SettingsController(host);
  });

  it('lists the declared groups', () => {
    const { data } = controller.groups();
    expect(data.map((group) => group.key)).toEqual([
      'negative_stock',
      'inspection_standard_limits',
    ]);
    expect(data[0]?.attributes[0]).toMatchObject({ key: 'allowed', default: false });
  });

  it('POL-3: a branch value wins over the company value, and the origin names the level', async () => {
    const subject = { subject: 'cold_store' };
    await controller.set(request(corporate), 'negative_stock', 'allowed', companyId, {
      commandId: uuidv7(),
      ...subject,
      value: true,
      version: null,
    });
    const inherited = await controller.effective(request(branchUser), 'negative_stock', {
      unitId: branchId,
      ...subject,
    });
    expect(inherited.data.attributes[0]).toMatchObject({
      value: true,
      origin: { kind: 'set', level: 'company', unitId: companyId },
    });

    await controller.set(request(branchUser), 'negative_stock', 'allowed', branchId, {
      commandId: uuidv7(),
      ...subject,
      value: false,
      version: null,
    });
    const own = await controller.effective(request(branchUser), 'negative_stock', {
      unitId: branchId,
      ...subject,
    });
    expect(own.data.attributes[0]).toMatchObject({ value: false, origin: { level: 'branch' } });

    const values = await controller.values(request(branchUser), 'negative_stock', 'allowed', {
      unitId: branchId,
      ...subject,
    });
    expect(values.data.levels.map((level) => level.level)).toEqual(['tenant', 'company', 'branch']);
  });

  it('refuses a branch user a company value with AUTH-006', async () => {
    await expect(
      controller.set(request(branchUser), 'negative_stock', 'allowed', companyId, {
        commandId: uuidv7(),
        subject: 'cold_store',
        value: true,
        version: null,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('refuses a write below a company lock with WRITE-001 on the attribute', async () => {
    await controller.set(request(corporate), 'negative_stock', 'allowed', companyId, {
      commandId: uuidv7(),
      subject: 'cold_store',
      value: false,
      locked: true,
      version: null,
    });
    await expect(
      controller.set(request(branchUser), 'negative_stock', 'allowed', branchId, {
        commandId: uuidv7(),
        subject: 'cold_store',
        value: true,
        version: null,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'allowed' }] });
  });

  it('answers WRITE-002 for a unit of no tenant and for a malformed scope', async () => {
    await expect(
      controller.set(request(corporate), 'negative_stock', 'allowed', uuidv7(), {
        commandId: uuidv7(),
        subject: 'cold_store',
        value: true,
        version: null,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    await expect(
      controller.set(request(corporate), 'negative_stock', 'allowed', 'branch-1', {
        commandId: uuidv7(),
        subject: 'cold_store',
        value: true,
        version: null,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });
});
