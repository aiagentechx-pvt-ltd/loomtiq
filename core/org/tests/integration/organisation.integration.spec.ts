import { and, eq } from 'drizzle-orm';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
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
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteStamp } from '@loomtiq/write';
import {
  createOrganisation,
  organisationEdit,
  organisationSave,
  organisationView,
  readBranchLabels,
  readOrganisation,
  readOrganisationLabel,
  updateOrganisation,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { findOrganisation, insertBranch, insertOrganisation } from '../../infra/repository';
import { organisation } from '../../infra/schema';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register([organisationView, organisationSave, organisationEdit]);

const VIEW = permissionKey(organisationView);
const SAVE = permissionKey(organisationSave);
const EDIT = permissionKey(organisationEdit);
/** Both write keys: create and change. */
const MANAGE = [SAVE, EDIT];

defineTenantIsolation(organisationSubject());

describe('organisation setup', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('creates one organisation and lets corporate see every company and branch', async () => {
    const tenant = home();
    const other = away();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);

    expect(await readOrganisation(caller(head, resolver))).toBeNull();
    expect(await readOrganisationLabel(caller(head, resolver))).toEqual({ name: null });

    const created = await createOrganisation(deps(head, resolver, MANAGE), {
      code: '  NW  ',
      name: '  Northwind  ',
      tenantId: tenant.id,
    });
    expect(created.data).toMatchObject({
      code: 'NW',
      name: 'Northwind',
      version: 1,
      createdBy: head.email,
      updatedBy: head.email,
    });

    const loaded = await readOrganisation(caller(head, resolver));
    expect(loaded).toMatchObject({
      id: created.data.id,
      code: 'NW',
      name: 'Northwind',
      createdBy: head.email,
      updatedBy: head.email,
    });

    const extraId = uuidv7();
    const companyA = tenant.companies[0];
    if (!companyA) {
      throw new Error('the fixture needs a company');
    }
    await withScoped(head, resolver, (tx) =>
      insertBranch(tx, {
        id: extraId,
        companyId: companyA.id,
        code: 'extra',
        name: 'Extra',
        stamp: stampFor(head),
      }),
    );
    expect(await resolver.resolve(authOf(head))).toEqual({
      branchIds: [...tenant.branches.map((item) => item.id), extraId].sort(),
      companyIds: tenant.companies.map((item) => item.id).sort(),
    });
    const otherHead = await resolver.resolve(authOf(other.users.corporate));
    expect(otherHead.branchIds).not.toContain(extraId);
    expect(otherHead.companyIds).toEqual(other.companies.map((item) => item.id).sort());
  });

  it('rejects a second organisation and an installation-wide code or name', async () => {
    const tenant = home();
    const other = away();
    const resolver = orgScopeResolver(database.app);
    await createOrganisation(deps(tenant.users.corporate, resolver, MANAGE), {
      code: 'NW',
      name: 'Northwind',
    });

    await expect(
      createOrganisation(deps(tenant.users.corporate, resolver, MANAGE), {
        code: 'OTHER',
        name: 'Other house',
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', message: 'Already exists' });

    await expect(
      createOrganisation(deps(other.users.corporate, resolver, MANAGE), {
        code: 'NW',
        name: 'Other house',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'code', message: 'Already exists' }],
    });
    await expect(
      createOrganisation(deps(other.users.corporate, resolver, MANAGE), {
        code: 'OTHER',
        name: 'Northwind',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'name', message: 'Already exists' }],
    });
    expect(await readOrganisation(caller(other.users.corporate, resolver))).toBeNull();
  });

  it('stores code and name as entered and rejects a case-only duplicate', async () => {
    const tenant = home();
    const other = away();
    const resolver = orgScopeResolver(database.app);
    const created = await createOrganisation(deps(tenant.users.corporate, resolver, MANAGE), {
      code: 'DEMO',
      name: 'Demo Textiles',
    });
    expect(created.data).toMatchObject({ code: 'DEMO', name: 'Demo Textiles' });

    await expect(
      createOrganisation(deps(other.users.corporate, resolver, MANAGE), {
        code: 'Demo',
        name: 'Other house',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'code', message: 'Already exists' }],
    });
    await expect(
      createOrganisation(deps(other.users.corporate, resolver, MANAGE), {
        code: 'OTHER',
        name: 'demo textiles',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'name', message: 'Already exists' }],
    });

    const stored = await readOrganisation(caller(tenant.users.corporate, resolver));
    expect(stored).toMatchObject({ code: 'DEMO', name: 'Demo Textiles' });
  });

  it('updates the name, ignores a submitted code, and returns WRITE-003 with the latest record', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createOrganisation(deps(head, resolver, MANAGE), {
      code: 'NW',
      name: 'Northwind',
    });
    const revised = await updateOrganisation(deps(head, resolver, MANAGE), {
      name: 'Northwind Foods',
      version: created.data.version,
      code: 'HACK',
    });
    expect(revised.data).toMatchObject({
      code: 'NW',
      name: 'Northwind Foods',
      version: 2,
      updatedBy: head.email,
      createdBy: head.email,
    });

    await expect(
      updateOrganisation(deps(head, resolver, MANAGE), {
        name: 'Stale',
        version: created.data.version,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      status: 409,
      conflict: {
        version: 2,
        changedBy: { type: 'user', displayName: head.email },
        server: { code: 'NW', name: 'Northwind Foods', version: 2, updatedBy: head.email },
      },
    });

    const history = await withAuditedTransaction(
      database.app,
      authOf(head),
      resolver,
      { type: 'user', id: head.id, label: head.email },
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'org', entity: 'organisation', entityId: created.data.id, limit: 20 },
          [],
        ),
    );
    expect(
      history.items.some((item) => item.fieldName === 'name' && item.after === 'Northwind Foods'),
    ).toBe(true);
    expect(
      history.items.some((item) => item.fieldName === 'write_outcome' && item.after === 'updated'),
    ).toBe(true);
    expect(
      history.items.some((item) => item.fieldName === 'write_outcome' && item.after === 'conflict'),
    ).toBe(true);
    expect(history.items.every((item) => item.branchId === null)).toBe(true);
    const kept = await readOrganisation(caller(head, resolver));
    expect(kept?.name).toBe('Northwind Foods');
    expect(kept?.version).toBe(2);
  });

  it('refuses branch and company writers and a corporate user without manage', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const branchUser = tenant.users.branch[0];
    const companyUser = tenant.users.company[0];
    if (!branchUser || !companyUser) {
      throw new Error('the fixture needs a branch user and a company user');
    }
    await createOrganisation(deps(tenant.users.corporate, resolver, MANAGE), {
      code: 'NW',
      name: 'Northwind',
    });

    await expect(
      createOrganisation(deps(branchUser, resolver, [VIEW, ...MANAGE]), { code: 'NO', name: 'No' }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      updateOrganisation(deps(companyUser, resolver, MANAGE), { name: 'No', version: 1 }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(readOrganisation(caller(branchUser, resolver))).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      updateOrganisation(deps(tenant.users.corporate, resolver, [VIEW]), {
        name: 'No',
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    expect(await readOrganisationLabel(caller(branchUser, resolver))).toEqual({
      name: 'Northwind',
    });
    expect((await readOrganisation(caller(tenant.users.corporate, resolver)))?.code).toBe('NW');
  });

  it('names the branches a signed-in user works in, and no others', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const companyName = (id: string) => tenant.companies.find((item) => item.id === id)?.name;

    const all = await readBranchLabels(caller(tenant.users.corporate, resolver));
    expect(all.branches).toEqual(
      [...tenant.branches]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((item) => ({
          id: item.id,
          code: item.code,
          name: item.name,
          companyId: item.companyId,
          companyName: companyName(item.companyId),
          active: true,
        })),
    );

    const clerk = tenant.users.branch[0];
    if (!clerk || clerk.assignment.level !== 'branch') {
      throw new Error('the fixture needs a branch user');
    }
    const own = await readBranchLabels(caller(clerk, resolver));
    expect(own.branches.map((item) => item.id)).toEqual([clerk.assignment.branchId]);
  });
});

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

function stampFor(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function withScoped(
  user: SeededUser,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<unknown>,
): Promise<unknown> {
  return withAuditedTransaction(
    database.app,
    authOf(user),
    resolver,
    { type: 'user', id: user.id, label: user.email },
    run,
  );
}

function organisationSubject(): TenantIsolationSubject {
  return {
    name: 'org.organisation',
    schema: 'org',
    table: 'organisation',
    ownership: 'tenant',
    async insertOwn(tx, tenant) {
      const row = await insertOrganisation(tx, {
        id: uuidv7(),
        code: tenant.code,
        name: tenant.name,
        stamp: stampOf(tenant),
      });
      return row.id;
    },
    readById: (tx, id) => findOrganisation(tx).then((row) => (row?.id === id ? row : null)),
    updateById: (tx, id) => bumpOrganisation(tx, id),
    async insertForeign(tx, _actor, victim) {
      await insertOrganisation(tx, {
        id: uuidv7(),
        code: 'foreign',
        name: 'Foreign',
        stamp: stampOf(victim),
      });
    },
  };
}

function stampOf(tenant: SeededTenant): WriteStamp {
  return stampFor(tenant.users.corporate);
}

async function bumpOrganisation(tx: AppDatabase, id: string): Promise<number> {
  const current = await findOrganisation(tx);
  if (!current || current.id !== id) {
    return 0;
  }
  const updated = await tx
    .update(organisation)
    .set({ name: 'touched', version: current.version + 1, updatedAt: new Date() })
    .where(and(eq(organisation.id, current.id), eq(organisation.version, current.version)))
    .returning({ id: organisation.id });
  return updated.length;
}
