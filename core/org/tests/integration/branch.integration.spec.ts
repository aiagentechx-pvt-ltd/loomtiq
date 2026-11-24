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
import { snapshotLegalCompany } from '@loomtiq/contracts';
import type { WriteStamp as Stamp } from '@loomtiq/write';
import {
  createBranch,
  branchEdit,
  branchSave,
  listBranches,
  moveBranch,
  readBranch,
  readBranchByCode,
  setBranchStatus,
  updateBranch,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { insertBranch } from '../../infra/repository';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
catalogue.register([branchSave, branchEdit]);

const SAVE = permissionKey(branchSave);
const EDIT = permissionKey(branchEdit);
/** Both write keys: create and change. */
const MANAGE = [SAVE, EDIT];

const legal = {
  registeredName: 'Demo Textiles (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

const site = {
  address: 'Export Processing Zone',
  latitude: 7.17,
  longitude: 79.88,
  timeZone: 'Asia/Kolkata',
  ...legal,
};

describe('branch maintenance', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('stores DEMO as typed and rejects demo on the same organisation', async () => {
    const tenant = home();
    const other = away();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const company = tenant.companies[0];
    const otherCompany = other.companies[0];
    if (!company || !otherCompany) {
      throw new Error('the fixture needs a company');
    }

    const seeded = tenant.branches[0];
    if (!seeded) {
      throw new Error('the fixture needs a branch');
    }
    expect(await readBranchByCode(caller(head, resolver), seeded.code)).toMatchObject({
      address: null,
    });

    const created = await createBranch(deps(head, resolver, MANAGE), {
      code: 'DEMO',
      name: 'North',
      companyId: company.id,
      ...site,
    });
    expect(created.data).toMatchObject({
      code: 'DEMO',
      name: 'North',
      companyId: company.id,
      version: 1,
      active: true,
      timeZone: 'Asia/Kolkata',
      legalCompany: { ...legal, exportCode: null, customsCode: null },
    });

    const createdHistory = await withScoped(head, resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'org', entity: 'branch', entityId: created.data.id, limit: 20 },
        [created.data.id],
      ),
    );
    expect(createdHistory.items.length).toBeGreaterThan(0);
    expect(createdHistory.items.every((item) => item.branchId === created.data.id)).toBe(true);

    const revised = await updateBranch(deps(head, resolver, MANAGE), 'DEMO', {
      ...site,
      name: 'North Revised',
      version: created.data.version,
    });
    const inactive = await setBranchStatus(deps(head, resolver, MANAGE), 'DEMO', {
      active: false,
      version: revised.data.version,
    });
    const written = await withScoped(head, resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'org', entity: 'branch', entityId: created.data.id, limit: 50 },
        [created.data.id],
      ),
    );
    expect(
      written.items.some(
        (item) =>
          item.fieldName === 'name' &&
          item.after === 'North Revised' &&
          item.branchId === created.data.id,
      ),
    ).toBe(true);
    expect(
      written.items.some(
        (item) =>
          item.fieldName === 'active' && item.after === false && item.branchId === created.data.id,
      ),
    ).toBe(true);
    expect(inactive.data.active).toBe(false);
    await setBranchStatus(deps(head, resolver, MANAGE), 'DEMO', {
      active: true,
      version: inactive.data.version,
    });

    await expect(
      createBranch(deps(head, resolver, MANAGE), {
        code: 'demo',
        name: 'Other',
        companyId: company.id,
        ...site,
        registeredName: 'Other Registered',
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      message: 'Already exists',
      fields: [{ field: 'code', message: 'Already exists' }],
    });

    await expect(
      withScoped(head, resolver, (tx) =>
        insertBranch(tx, {
          id: uuidv7(),
          companyId: company.id,
          code: 'demo',
          name: 'Index',
          stamp: stampFor(head),
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => mentions(error, 'branch_tenant_code_lower_uidx'));

    const kept = await readBranchByCode(caller(head, resolver), 'demo');
    expect(kept?.code).toBe('DEMO');

    const sameName = await createBranch(deps(head, resolver, MANAGE), {
      code: 'N2',
      name: 'north',
      companyId: company.id,
      ...site,
      registeredName: 'North Two',
    });
    expect(sameName.data.name).toBe('north');
    expect(sameName.data.code).toBe('N2');

    const reused = await createBranch(deps(other.users.corporate, resolver, MANAGE), {
      code: 'DEMO',
      name: 'South',
      companyId: otherCompany.id,
      ...site,
      registeredName: 'South Registered',
    });
    expect(reused.data.code).toBe('DEMO');
    expect(await readBranchByCode(caller(head, resolver), 'DEMO')).toMatchObject({
      name: 'North Revised',
    });

    await expect(
      createBranch(deps(head, resolver, MANAGE), {
        code: 'NO-company',
        name: 'Missing',
        ...site,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'companyId', message: 'Company is required.' }],
    });

    await expect(listBranches(caller(head, resolver), {})).rejects.toMatchObject({
      message: 'Select a company',
    });
    const listed = await listBranches(caller(head, resolver), {
      companyId: company.id,
      search: 'demo',
    });
    expect(listed.rows.map((row) => row.code)).toContain('DEMO');
    expect(listed.rows.every((row) => row.companyId === company.id)).toBe(true);
  });

  it('hides the branch from the old company after a move and audits the change', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const companyA = tenant.companies[0];
    const companyB = tenant.companies[1];
    const companyUserA = tenant.users.company[0];
    const companyUserB = tenant.users.company[1];
    if (!companyA || !companyB || !companyUserA || !companyUserB) {
      throw new Error('the fixture needs two companies');
    }

    const created = await createBranch(deps(head, resolver, MANAGE), {
      code: 'DEMO',
      name: 'Main Branch',
      companyId: companyA.id,
      ...site,
      exportCode: 'EXP-1',
    });
    const seen = await listBranches(caller(companyUserA, resolver), {});
    expect(seen.rows.map((row) => row.code)).toContain('DEMO');
    expect(await readBranchByCode(caller(companyUserA, resolver), 'demo')).toMatchObject({
      companyId: companyA.id,
    });

    const captured = snapshotLegalCompany({
      source: 'branch',
      sourceId: created.data.id,
      legalCompany: created.data.legalCompany ?? {
        ...legal,
        exportCode: 'EXP-1',
        customsCode: null,
      },
    });

    await expect(
      moveBranch(deps(head, resolver, [SAVE]), 'DEMO', {
        version: created.data.version,
        companyId: companyB.id,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      moveBranch(deps(companyUserA, resolver, MANAGE), 'DEMO', {
        version: created.data.version,
        companyId: companyB.id,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      moveBranch(deps(head, resolver, MANAGE), 'DEMO', {
        version: created.data.version,
        companyId: companyA.id,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'companyId', message: 'Choose a different company.' }],
    });

    const moved = await moveBranch(deps(head, resolver, MANAGE), 'DEMO', {
      version: created.data.version,
      companyId: companyB.id,
    });
    expect(moved.data).toMatchObject({ companyId: companyB.id, code: 'DEMO', version: 2 });

    expect(
      (await listBranches(caller(companyUserA, resolver), {})).rows.map((row) => row.code),
    ).not.toContain('DEMO');
    expect(await readBranchByCode(caller(companyUserA, resolver), 'DEMO')).toBeNull();
    await expect(readBranch(caller(companyUserA, resolver), created.data.id)).rejects.toMatchObject(
      {
        code: 'not_found',
      },
    );
    expect(
      (await listBranches(caller(companyUserB, resolver), {})).rows.map((row) => row.code),
    ).toContain('DEMO');
    expect(
      (await listBranches(caller(head, resolver), { companyId: companyA.id })).rows.map(
        (row) => row.code,
      ),
    ).not.toContain('DEMO');
    expect(
      (await listBranches(caller(head, resolver), { companyId: companyB.id })).rows.map(
        (row) => row.code,
      ),
    ).toContain('DEMO');

    const history = await withScoped(head, resolver, (tx) =>
      listRecordHistory(
        tx,
        { module: 'org', entity: 'branch', entityId: created.data.id, limit: 20 },
        [created.data.id],
      ),
    );
    expect(
      history.items.some(
        (item) =>
          item.fieldName === 'company_id' &&
          item.before === companyA.id &&
          item.after === companyB.id,
      ),
    ).toBe(true);

    const revised = await updateBranch(deps(head, resolver, MANAGE), 'DEMO', {
      ...site,
      name: 'Main Branch',
      registeredName: 'Northwind Foods Ltd',
      exportCode: 'EXP-1',
      version: moved.data.version,
    });
    expect(revised.data.registeredName).toBe('Northwind Foods Ltd');
    expect(captured.legalCompany.registeredName).toBe('Demo Textiles (Pvt) Ltd');
    expect(captured.legalCompany.exportCode).toBe('EXP-1');
  });

  it('grants save, edit and view on their own', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const resolver = orgScopeResolver(database.app);
    const company = tenant.companies[0];
    if (!company) {
      throw new Error('the fixture needs a company');
    }
    const input = { code: 'SOLO', name: 'Solo', companyId: company.id, ...site };
    await expect(createBranch(deps(head, resolver, [EDIT]), input)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const created = await createBranch(deps(head, resolver, [SAVE]), input);
    await expect(
      updateBranch(deps(head, resolver, [SAVE]), 'SOLO', {
        ...site,
        name: 'Renamed',
        version: created.data.version,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      setBranchStatus(deps(head, resolver, [SAVE]), 'SOLO', {
        active: false,
        version: created.data.version,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const revised = await updateBranch(deps(head, resolver, [EDIT]), 'SOLO', {
      ...site,
      name: 'Renamed',
      version: created.data.version,
    });
    expect(revised.data.name).toBe('Renamed');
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

function stampFor(user: SeededUser): Stamp {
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
