import 'reflect-metadata';
import { Client } from 'pg';
import { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, uuidv7 } from '@loomtiq/db';
import type { SettingsDeps } from '@loomtiq/settings';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { orgScopeResolver } from '@loomtiq/org';
import { branchTodayInTransaction } from '../business-date';
import { buildModulePorts } from '../modules/ports';
import { turnaroundWindowPort } from '../settings/quality-worklist';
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
  let settings: SettingsDeps;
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
    const resolver = orgScopeResolver(database.app);
    settings = buildModulePorts({ db: database.app, resolver }).settings;
    const host: SettingsHost = { db: database.app, catalogue, resolver, settings };
    controller = new SettingsController(host);
  });

  it('lists the declared groups', () => {
    const { data } = controller.groups();
    expect(data.map((group) => group.key)).toEqual([
      'negative_stock',
      'inspection_standard_limits',
      'shelf_life',
      'quality_worklist',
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

  describe('#1547 what inventory asks about shelf life', () => {
    function inCommand<Answer>(
      ask: Parameters<typeof withScopedTransaction<Answer>>[3],
      db = database.app,
    ): Promise<Answer> {
      const { auth } = request(corporate).accessPrincipal;
      return withScopedTransaction(db, auth, orgScopeResolver(database.app), ask);
    }

    /** The ports the host wires, so a port left out of the wiring fails here too. */
    const hostPorts = () =>
      buildModulePorts({ db: database.app, resolver: orgScopeResolver(database.app) });

    const atBranchNow = () => ({ tenantId: corporate.tenantId, branchId, at: new Date() });

    const rulesAtBranch = () =>
      inCommand(async (tx) => hostPorts().inventory.shelfLifeRules?.(tx, atBranchNow()));

    const setForTenant = (attribute: string, value: unknown) =>
      controller.set(request(corporate), 'shelf_life', attribute, 'tenant', {
        commandId: uuidv7(),
        value,
        version: null,
      });

    it('#1547 TC1 a tenant that set nothing is warned at receipt and has no dispatch minimum', async () => {
      expect(await rulesAtBranch()).toEqual({
        receiptShortLife: 'warn',
        dispatchMinimumLife: null,
      });
    });

    it('#1547 TC2 the rules a tenant set apply at its branch', async () => {
      await setForTenant('receipt_short_life', 'refuse');
      await setForTenant('dispatch_min_life_amount', 6);
      await setForTenant('dispatch_min_life_unit', 'month');

      expect(await rulesAtBranch()).toEqual({
        receiptShortLife: 'refuse',
        dispatchMinimumLife: { amount: 6, unit: 'month' },
      });
    });

    it('#1547 TC3 an amount of zero is no minimum, whatever the unit', async () => {
      await setForTenant('dispatch_min_life_amount', 0);
      await setForTenant('dispatch_min_life_unit', 'month');

      expect((await rulesAtBranch())?.dispatchMinimumLife).toBeNull();
    });

    it('#1557 TC3 a dispatch is held to the least life the tenant set, and to none before that', async () => {
      const minimumOfDispatch = () =>
        inCommand((tx) => hostPorts().shipping.dispatchMinimumLife(tx, atBranchNow()));
      expect(await minimumOfDispatch()).toBeNull();

      await setForTenant('dispatch_min_life_amount', 6);
      await setForTenant('dispatch_min_life_unit', 'month');

      expect(await minimumOfDispatch()).toEqual({ amount: 6, unit: 'month' });
    });

    it('#1547 TC4 #1547 TC5 a running command gets the date of the branch without a second connection', async () => {
      await sql('update org.branch set time_zone = $1 where id = $2', ['Asia/Dhaka', branchId]);
      /** 18:30 UTC is 00:30 the next day at UTC+6. */
      const lateEvening = new Date('2026-12-25T18:30:00Z');
      // One connection only: a read that opened a second one would wait for it and never finish.
      const pool = createPool(database.appUrl, 1);
      try {
        const today = await inCommand(
          (tx) => branchTodayInTransaction(() => lateEvening)(tx, branchId),
          createDatabase(pool),
        );

        expect(today).toBe('2026-12-26');
      } finally {
        await pool.end();
      }
    });
  });

  describe('#1825 the turnaround window of the worklist summary', () => {
    const windowOf = () =>
      turnaroundWindowPort(
        { db: database.app, resolver: orgScopeResolver(database.app), settings },
        () => request(corporate).accessPrincipal.auth,
      )(branchId);

    it('#1825 TC1 has a default', async () => {
      expect(await windowOf()).toBe(30);
    });

    it('#1825 TC2 uses the tenant days', async () => {
      await controller.set(
        request(corporate),
        'quality_worklist',
        'turnaround_window_days',
        'tenant',
        {
          commandId: uuidv7(),
          value: 60,
          version: null,
        },
      );

      expect(await windowOf()).toBe(60);
    });

    it('#1825 TC3 refuses a window out of range', async () => {
      await expect(
        controller.set(request(corporate), 'quality_worklist', 'turnaround_window_days', 'tenant', {
          commandId: uuidv7(),
          value: 0,
          version: null,
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'value', message: 'settings.value.range' }],
      });
      await expect(
        controller.set(request(corporate), 'quality_worklist', 'turnaround_window_days', 'tenant', {
          commandId: uuidv7(),
          value: 366,
          version: null,
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'value', message: 'settings.value.range' }],
      });
    });
  });
});
