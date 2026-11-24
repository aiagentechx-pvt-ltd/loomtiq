import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  applyOrgSeed,
  defineTenantIsolation,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  costCentreEdit,
  costCentreSave,
  costCentreView,
  createCostCentre,
  createUnit,
  listCostCentres,
  orgUnitEdit,
  orgUnitSave,
  readCostCentre,
  setUnitInactive,
  updateCostCentre,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { costCentre, costCentreMapping } from '../../infra/schema';
import {
  findCostCentre,
  insertCostCentre,
  insertMapping,
} from '../../infra/cost-centre-repository';
import { insertUnit } from '../../infra/unit-repository';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register([costCentreView, costCentreSave, costCentreEdit, orgUnitSave, orgUnitEdit]);

const SAVE = permissionKey(costCentreSave);
const EDIT = permissionKey(costCentreEdit);
const UNIT_SAVE = permissionKey(orgUnitSave);
const UNIT_EDIT = permissionKey(orgUnitEdit);

defineTenantIsolation(costCentreSubject());
defineTenantIsolation(costCentreMappingSubject());

describe('cost centres', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    for (const tenant of database.fixture.tenants) {
      for (const owner of tenant.companies) {
        await scoped(tenant.users.corporate, (tx) =>
          insertUnit(tx, {
            id: owner.id,
            level: 'company',
            code: null,
            name: null,
            hidden: false,
            activeFrom: '2020-01-01',
            stamp: stampOf(tenant.users.corporate),
          }),
        );
      }
    }
  });

  async function division(head: SeededUser, resolver: ScopeResolver, code: string) {
    const owner = home().companies[0];
    if (!owner) {
      throw new Error('the fixture needs a company');
    }
    const created = await createUnit(deps(head, resolver, [UNIT_SAVE]), {
      level: 'division',
      parentId: owner.id,
      code,
      name: `Division ${code}`,
      activeFrom: '2024-04-01',
    });
    return created.data;
  }

  it('creates a cost centre with a dated mapping to a unit, and lists it as of a date', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const food = await division(head, resolver, 'PL');
    const knitting = await division(head, resolver, 'FD');

    const created = await createCostCentre(deps(head, resolver, [SAVE]), {
      code: 'CC401',
      description: 'Quality laboratory',
      mustBeChosenOn: ['expense_voucher'],
      mappings: [{ unitId: food.id, validFrom: '2024-04-01' }],
    });
    expect(created.data).toMatchObject({
      code: 'CC401',
      description: 'Quality laboratory',
      active: true,
      mustBeChosenOn: ['expense_voucher'],
      version: 1,
    });
    expect(created.data.mappings).toEqual([
      expect.objectContaining({ unitId: food.id, level: 'division', unitCode: 'PL' }),
    ]);

    await createCostCentre(deps(head, resolver, [SAVE]), {
      code: 'CC210',
      description: 'Mill maintenance',
      mappings: [
        { unitId: food.id, validFrom: '2024-04-01' },
        { unitId: knitting.id, validFrom: '2024-04-01' },
      ],
    });
    const owner = home().companies[0];
    await createCostCentre(deps(head, resolver, [SAVE]), {
      code: 'CC001',
      description: 'Head office',
      mappings: [{ unitId: owner?.id ?? uuidv7(), validFrom: '2024-04-01' }],
    });

    const all = await listCostCentres(caller(head, resolver), { asOf: '2025-01-01' });
    expect(all.rows.map((row) => row.code)).toEqual(['CC001', 'CC210', 'CC401']);
    const onFood = await listCostCentres(caller(head, resolver), {
      asOf: '2025-01-01',
      unitId: food.id,
    });
    expect(onFood.rows.map((row) => row.code)).toEqual(['CC210', 'CC401']);
    const onCompany = await listCostCentres(caller(head, resolver), {
      asOf: '2025-01-01',
      mappedLevel: 'company',
    });
    expect(onCompany.rows.map((row) => row.code)).toEqual(['CC001']);
    const found = await listCostCentres(caller(head, resolver), { search: 'lab' });
    expect(found.rows.map((row) => row.code)).toEqual(['CC401']);
    const byUnit = await listCostCentres(caller(head, resolver), { search: 'division fd' });
    expect(byUnit.rows.map((row) => row.code)).toEqual(['CC210']);
    const early = await listCostCentres(caller(head, resolver), {
      asOf: '2024-03-31',
      unitId: food.id,
    });
    expect(early.rows).toEqual([]);
  });

  it('keeps the code unique ignoring case and never reuses it', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCostCentre(deps(head, resolver, [SAVE]), {
      code: 'CC104',
      description: 'Assembly line operations',
    });
    await expect(
      createCostCentre(deps(head, resolver, [SAVE]), { code: 'cc104', description: 'Again' }),
    ).rejects.toMatchObject({ fields: [{ field: 'code', message: 'Already exists' }] });
    await updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
      description: 'Assembly line operations',
      active: false,
      mustBeChosenOn: [],
      version: created.data.version,
    });
    await expect(
      createCostCentre(deps(head, resolver, [SAVE]), { code: 'CC104', description: 'Reuse' }),
    ).rejects.toMatchObject({ fields: [{ field: 'code' }] });
    const inactive = await listCostCentres(caller(head, resolver), { status: 'inactive' });
    expect(inactive.rows.map((row) => row.code)).toEqual(['CC104']);
    expect((await listCostCentres(caller(head, resolver), { status: 'active' })).rows).toEqual([]);
  });

  it('adds and ends mappings with dates, refuses overlap, and never deletes a mapping', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const food = await division(head, resolver, 'PL');
    const created = await createCostCentre(deps(head, resolver, [SAVE]), {
      code: 'CC105',
      description: 'Trim store',
      mappings: [{ unitId: food.id, validFrom: '2024-04-01' }],
    });
    const first = created.data.mappings[0];
    if (!first) {
      throw new Error('the mapping was not created');
    }
    await expect(
      updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
        description: 'Trim store',
        active: true,
        mustBeChosenOn: [],
        addMappings: [{ unitId: food.id, validFrom: '2025-01-01', validTo: null }],
        version: created.data.version,
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'addMappings',
          message: 'This cost centre is already mapped to that unit for those dates.',
        },
      ],
    });
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 24 * 3_600_000).toISOString().slice(0, 10);
    // An open mapping cannot be ended in the past: history never changes.
    await expect(
      updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
        description: 'Trim store',
        active: true,
        mustBeChosenOn: [],
        endMappings: [{ id: first.id, validTo: yesterday }],
        version: created.data.version,
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'endMappings', message: 'A mapping cannot end in the past.' }],
    });
    const ended = await updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
      description: 'Trim store',
      active: true,
      mustBeChosenOn: ['stock_issue'],
      endMappings: [{ id: first.id, validTo: today }],
      addMappings: [{ unitId: food.id, validFrom: today, validTo: null }],
      version: created.data.version,
    });
    expect(ended.data.version).toBe(2);
    const read = await readCostCentre(caller(head, resolver), created.data.id, yesterday);
    expect(read?.mappings).toHaveLength(1);
    expect(read?.allMappings.map((mapping) => [mapping.validFrom, mapping.validTo])).toEqual([
      ['2024-04-01', today],
      [today, null],
    ]);
    // A mapping that has ended cannot be re-dated.
    await expect(
      updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
        description: 'Trim store',
        active: true,
        mustBeChosenOn: [],
        endMappings: [{ id: first.id, validTo: '2999-01-01' }],
        version: ended.data.version,
      }),
    ).rejects.toMatchObject({
      fields: [{ field: 'endMappings', message: 'A mapping that has ended cannot be changed.' }],
    });
    expect(read?.mustBeChosenOn).toEqual(['stock_issue']);
    await expect(
      updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
        description: 'Trim store',
        active: true,
        mustBeChosenOn: [],
        endMappings: [{ id: uuidv7(), validTo: '2999-01-01' }],
        version: ended.data.version,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'endMappings' }] });
    await expect(
      updateCostCentre(deps(head, resolver, [EDIT]), created.data.id, {
        description: 'Stale',
        active: true,
        mustBeChosenOn: [],
        version: created.data.version,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });

  it('refuses a mapping to an inactive unit and to a missing unit', async () => {
    const head = home().users.corporate;
    const resolver = orgScopeResolver(database.app);
    const food = await division(head, resolver, 'PL');
    await setUnitInactive(deps(head, resolver, [UNIT_EDIT]), food.id, {
      inactiveFrom: '2025-01-01',
      version: food.version,
    });
    let counter = 0;
    const attempt = (unitId: string, validFrom: string) => {
      counter += 1;
      return createCostCentre(deps(head, resolver, [SAVE]), {
        code: `X${counter}`,
        description: 'Probe',
        mappings: [{ unitId, validFrom }],
      });
    };
    await expect(attempt(food.id, '2025-02-01')).rejects.toMatchObject({
      fields: [{ field: 'addMappings', message: 'The unit is inactive. Choose an active unit.' }],
    });
    await expect(attempt(uuidv7(), '2025-02-01')).rejects.toMatchObject({
      fields: [{ field: 'addMappings', message: 'The unit was not found.' }],
    });
    await expect(attempt(food.id, '2024-12-31')).resolves.toBeDefined();
  });

  it('allows only a corporate assignment and hides other tenants', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const companyUser = tenant.users.company[0];
    if (!companyUser) {
      throw new Error('the fixture needs a company user');
    }
    await expect(listCostCentres(caller(companyUser, resolver), {})).rejects.toMatchObject({
      name: 'AuthError',
    });
    await expect(
      createCostCentre(deps(companyUser, resolver, [SAVE]), { code: 'X', description: 'X' }),
    ).rejects.toMatchObject({ name: 'AuthError' });
    const foreign = await createCostCentre(deps(away().users.corporate, resolver, [SAVE]), {
      code: 'SECRET',
      description: 'Other tenant',
    });
    expect((await listCostCentres(caller(tenant.users.corporate, resolver), {})).rows).toEqual([]);
    expect(
      await readCostCentre(caller(tenant.users.corporate, resolver), foreign.data.id, undefined),
    ).toBeNull();
    await expect(
      createCostCentre(deps(tenant.users.corporate, resolver, [SAVE]), {
        code: 'SECRET',
        description: 'Mine',
      }),
    ).resolves.toBeDefined();
  });
});

function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), orgScopeResolver(database.app), run);
}

function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

function away(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function caller(user: SeededUser, resolver: ScopeResolver): OrgCaller {
  return { db: database.app, auth: authOf(user), resolver };
}

function deps(user: SeededUser, resolver: ScopeResolver, granted: readonly string[]): OrgWriteDeps {
  return {
    db: database.app,
    catalogue,
    resolver,
    auth: authOf(user),
    granted: new Set(granted),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function costCentreSubject(): TenantIsolationSubject {
  return {
    name: 'org.cost_centre',
    schema: 'org',
    table: 'cost_centre',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertCostCentre(tx, {
        id,
        code: 'ISO',
        description: 'Isolation',
        mustBeChosenOn: [],
        stamp: stampOf(tenant.users.corporate),
      });
      return id;
    },
    readById: async (tx, id) => (await findCostCentre(tx, id)) ?? undefined,
    updateById: async (tx, id) => {
      const rows = await tx
        .update(costCentre)
        .set({ description: 'Touched' })
        .where(eq(costCentre.id, id))
        .returning({ id: costCentre.id });
      return rows.length;
    },
    insertForeign: async (tx, actor, victim) => {
      await tx.insert(costCentre).values({
        id: uuidv7(),
        ...stampInsert({ ...stampOf(actor.users.corporate), tenantId: victim.id }),
        code: 'FOREIGN',
        description: 'Foreign',
      });
    },
  };
}

function costCentreMappingSubject(): TenantIsolationSubject {
  async function seedPair(tx: AppDatabase, tenant: SeededTenant) {
    const stamp = stampOf(tenant.users.corporate);
    const unitId = uuidv7();
    const costCentreId = uuidv7();
    await insertUnit(tx, {
      id: unitId,
      level: 'division',
      code: `U${unitId.slice(-6)}`,
      name: 'Mapped',
      hidden: false,
      activeFrom: '2024-04-01',
      stamp,
    });
    await insertCostCentre(tx, {
      id: costCentreId,
      code: `C${costCentreId.slice(-6)}`,
      description: 'Mapped',
      mustBeChosenOn: [],
      stamp,
    });
    return { unitId, costCentreId, stamp };
  }
  return {
    name: 'org.cost_centre_mapping',
    schema: 'org',
    table: 'cost_centre_mapping',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const { unitId, costCentreId, stamp } = await seedPair(tx, tenant);
      const id = uuidv7();
      await insertMapping(tx, {
        id,
        costCentreId,
        unitId,
        validFrom: '2024-04-01',
        validTo: null,
        stamp,
      });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(costCentreMapping).where(eq(costCentreMapping.id, id)))[0],
    updateById: async (tx, id) => {
      const rows = await tx
        .update(costCentreMapping)
        .set({ validTo: '2030-01-01' })
        .where(eq(costCentreMapping.id, id))
        .returning({ id: costCentreMapping.id });
      return rows.length;
    },
    insertForeign: async (tx, actor, victim) => {
      const { unitId, costCentreId, stamp } = await seedPair(tx, actor);
      await tx.insert(costCentreMapping).values({
        id: uuidv7(),
        ...stampInsert({ ...stamp, tenantId: victim.id }),
        costCentreId,
        unitId,
        validFrom: '2024-04-01',
      });
    },
  };
}
