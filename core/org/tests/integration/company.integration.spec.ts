import { and, eq } from 'drizzle-orm';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  applyOrgSeed,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteStamp } from '@loomtiq/write';
import {
  createCompany,
  listCompanies,
  readCompanyByCode,
  readCompanyWhereUsed,
  setCompanyStatus,
  companyEdit,
  companySave,
  companyView,
  updateCompany,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { insertCompany } from '../../infra/repository';
import { branch as branchTable } from '../../infra/schema';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register([companyView, companySave, companyEdit]);

const VIEW = permissionKey(companyView);
const SAVE = permissionKey(companySave);
const EDIT = permissionKey(companyEdit);
/** Both write keys: create and change. */
const MANAGE = [SAVE, EDIT];

const legal = {
  registeredName: 'Demo Textiles (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

describe('Company maintenance', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('stores the code as typed and rejects another case on the same tenant', async () => {
    const tenant = home();
    const other = away();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);

    const created = await createCompany(deps(head, resolver, MANAGE), {
      code: 'Demo',
      name: 'North',
      ...legal,
    });
    expect(created.data).toMatchObject({
      code: 'Demo',
      name: 'North',
      version: 1,
      active: true,
      createdBy: head.email,
      legalCompany: { ...legal, exportCode: null, customsCode: null },
    });

    await expect(
      createCompany(deps(head, resolver, MANAGE), {
        code: 'DEMO',
        name: 'Other',
        ...legal,
        registeredName: 'Other Registered',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'code', message: 'Already exists' }],
    });

    await expect(
      withScoped(head, resolver, (tx) =>
        insertCompany(tx, {
          id: uuidv7(),
          code: 'demo',
          name: 'Index',
          stamp: stampFor(head),
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => mentions(error, 'company_tenant_code_lower_uidx'));

    const kept = await readCompanyByCode(caller(head, resolver), 'demo');
    expect(kept?.code).toBe('Demo');

    const sameName = await createCompany(deps(head, resolver, MANAGE), {
      code: 'N2',
      name: 'north',
      ...legal,
      registeredName: 'North Two',
    });
    expect(sameName.data.name).toBe('north');
    expect(sameName.data.code).toBe('N2');

    const reused = await createCompany(deps(other.users.corporate, resolver, MANAGE), {
      code: 'Demo',
      name: 'South',
      ...legal,
      registeredName: 'South Registered',
    });
    expect(reused.data.code).toBe('Demo');
    expect(await readCompanyByCode(caller(head, resolver), 'Demo')).toMatchObject({
      name: 'North',
    });
  });

  it('updates the name, ignores a submitted code, and returns WRITE-003', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const created = await createCompany(deps(head, resolver, MANAGE), {
      code: 'Demo',
      name: 'North',
      ...legal,
    });
    const revised = await updateCompany(deps(head, resolver, MANAGE), 'demo', {
      name: 'North Foods',
      ...legal,
      version: created.data.version,
      code: 'HACK',
    });
    expect(revised.data).toMatchObject({
      code: 'Demo',
      name: 'North Foods',
      version: 2,
      updatedBy: head.email,
    });

    await expect(
      updateCompany(deps(head, resolver, MANAGE), 'Demo', {
        name: 'Stale',
        ...legal,
        version: created.data.version,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      status: 409,
      conflict: {
        version: 2,
        changedBy: { type: 'user', displayName: head.email },
        server: { code: 'Demo', name: 'North Foods', version: 2 },
      },
    });

    const history = await withScoped(head, resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'org', entity: 'company', entityId: created.data.id, limit: 20 },
        [],
      ),
    );
    expect(history.items.some((item) => item.fieldName === 'code' && item.after === 'Demo')).toBe(
      true,
    );
    expect(
      history.items.some((item) => item.fieldName === 'name' && item.after === 'North Foods'),
    ).toBe(true);
    expect(history.items.some((item) => item.fieldName === 'legal_company')).toBe(true);
  });

  it('blocks deactivate while a branch is active, then allows it and a later reactivate', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const company = tenant.companies[0];
    const branch = tenant.branches.find((item) => item.companyId === company?.id);
    if (!company || !branch) {
      throw new Error('the fixture needs a company and its branch');
    }

    const loaded = await readCompanyByCode(caller(head, resolver), company.code);
    if (!loaded) {
      throw new Error('corporate should see the seeded company');
    }
    const used = await readCompanyWhereUsed(caller(head, resolver), company.code);
    expect(used?.blocked).toBe(true);
    expect(used?.items.some((item) => item.kind === 'branch' && item.code === branch.code)).toBe(
      true,
    );

    await expect(
      setCompanyStatus(deps(head, resolver, MANAGE), company.code, {
        active: false,
        version: loaded.version,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: `${loaded.name} has active branches or warehouses. Deactivate is blocked until they are inactive.`,
    });

    const retired = await withScoped(head, resolver, async (tx) => {
      const rows = await tx
        .update(branchTable)
        .set({ active: false, version: 2, updatedAt: new Date() })
        .where(and(eq(branchTable.id, branch.id), eq(branchTable.version, 1)))
        .returning({ id: branchTable.id });
      return rows.length;
    });
    expect(retired).toBe(1);

    const inactive = await setCompanyStatus(deps(head, resolver, MANAGE), company.code, {
      active: false,
      version: loaded.version,
    });
    expect(inactive.data.active).toBe(false);
    const active = await setCompanyStatus(deps(head, resolver, MANAGE), company.code, {
      active: true,
      version: inactive.data.version,
    });
    expect(active.data.active).toBe(true);

    const history = await withScoped(head, resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'org', entity: 'company', entityId: loaded.id, limit: 20 },
        [],
      ),
    );
    expect(history.items.some((item) => item.fieldName === 'active' && item.after === false)).toBe(
      true,
    );
  });

  it('scopes the list and refuses branch readers and writers without corporate manage', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const companyUser = tenant.users.company[0];
    const branchUser = tenant.users.branch[0];
    const own = tenant.companies[0];
    if (!companyUser || !branchUser || !own) {
      throw new Error('the fixture needs a company user and a branch user');
    }

    const listed = await listCompanies(caller(companyUser, resolver), {});
    expect(listed.rows.map((row) => row.code)).toEqual([own.code]);
    expect(
      await readCompanyByCode(caller(companyUser, resolver), tenant.companies[1]?.code ?? ''),
    ).toBeNull();

    const headList = await listCompanies(caller(head, resolver), {});
    expect(headList.rows.map((row) => row.code).sort()).toEqual(
      tenant.companies.map((row) => row.code).sort(),
    );

    await expect(listCompanies(caller(branchUser, resolver), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(readCompanyByCode(caller(branchUser, resolver), own.code)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      createCompany(deps(companyUser, resolver, [VIEW, ...MANAGE]), {
        code: 'Nope',
        name: 'Nope',
        ...legal,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      createCompany(deps(head, resolver, [VIEW]), { code: 'Nope', name: 'Nope', ...legal }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    const created = await createCompany(deps(head, resolver, MANAGE), {
      code: 'Harbour',
      name: 'Harbour',
      ...legal,
      registeredName: 'Harbour Foods',
    });
    const found = await listCompanies(caller(head, resolver), { search: 'HARBOUR foods' });
    expect(found.rows.map((row) => row.code)).toContain('Harbour');
    expect(created.data.registeredName).toBe('Harbour Foods');
  });
});

function mentions(error: unknown, text: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { constraint?: unknown; message?: unknown; cause?: unknown };
    if (record.constraint === text) {
      return true;
    }
    if (typeof record.message === 'string' && record.message.includes(text)) {
      return true;
    }
    current = current instanceof Error ? current.cause : record.cause;
  }
  return false;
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

function stampFor(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
}

function withScoped<T>(
  user: SeededUser,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withAuditedTransaction(
    database.app,
    authOf(user),
    resolver,
    { type: 'user', id: user.id, label: user.email },
    run,
  );
}
