import { and, eq } from 'drizzle-orm';
import { listRecordHistory, withAuditedTransaction, type AuditActor } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { legalCompanySchema, snapshotLegalCompany } from '@loomtiq/contracts';
import {
  requireScopedRow,
  ScopedRecordNotFoundError,
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  applyOrgSeed,
  asEndpoint,
  createTestIssuer,
  defineTenantIsolation,
  RejectedTestTokenError,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { WriteError, type WriteStamp } from '@loomtiq/write';
import {
  createBranchSetting,
  createCompanySetting,
  moveBranchToCompany,
  readBranch,
  readBranchSetting,
  updateBranchSetting,
  updateLegalCompany,
  type OrgCaller,
  type OrgWriteDeps,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { branch, branchSetting, company, companySetting } from '../../infra/schema';
import {
  findBranch,
  findBranchSetting,
  findCompany,
  findCompanySetting,
  insertBranch,
  insertBranchSetting,
  insertCompany,
  insertCompanySetting,
} from '../../infra/repository';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();

defineTenantIsolation(branchSettingSubject());
defineTenantIsolation(companySettingSubject());
defineTenantIsolation(companySubject());
defineTenantIsolation(branchSubject());

describe('org scope model', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('resolves branch, company, and corporate from org.branch.company_id', async () => {
    const tenant = home();
    const other = away();
    const resolver = orgScopeResolver(database.app);
    const companyA = tenant.companies[0];
    const companyB = tenant.companies[1];
    const branchA = tenant.branches[0];
    const branchB = tenant.branches[1];
    if (!companyA || !companyB || !branchA || !branchB) {
      throw new Error('the fixture needs two companies and two branches');
    }
    const extraId = uuidv7();
    await withScopedTransaction(database.app, authOf(tenant.users.corporate), resolver, (tx) =>
      insertBranch(tx, {
        id: extraId,
        companyId: companyA.id,
        code: 'extra',
        name: 'Extra',
        stamp: stampFor(tenant.users.corporate),
      }),
    );

    const branchUser = tenant.users.branch[0];
    const companyUser = tenant.users.company[0];
    if (!branchUser || !companyUser) {
      throw new Error('the fixture needs a branch user and a company user');
    }
    expect(await resolver.resolve(authOf(branchUser))).toEqual({
      branchIds: [branchA.id],
      companyIds: [companyA.id],
    });
    expect(await resolver.resolve(authOf(companyUser))).toEqual({
      branchIds: [branchA.id, extraId].sort(),
      companyIds: [companyA.id],
    });
    expect(await resolver.resolve(authOf(tenant.users.corporate))).toEqual({
      branchIds: [branchA.id, extraId, branchB.id].sort(),
      companyIds: [companyA.id, companyB.id].sort(),
    });
    const otherHead = await resolver.resolve(authOf(other.users.corporate));
    expect(otherHead.branchIds).not.toContain(branchA.id);
    expect(otherHead.companyIds).toEqual(other.companies.map((item) => item.id).sort());
  });

  it('returns not-found for a branch-owned row of another branch', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const owner = tenant.users.branch[0];
    const other = tenant.users.branch[1];
    const branch = tenant.branches[0];
    if (!owner || !other || !branch) {
      throw new Error('the fixture needs two branch users');
    }
    const created = await createBranchSetting(
      writeDeps(tenant.users.corporate, resolver),
      branch.id,
      {
        code: 'calendar',
        name: 'Calendar',
      },
    );
    const settingId = created.data.id;

    await expect(readBranchSetting(caller(other, resolver), settingId)).rejects.toBeInstanceOf(
      ScopedRecordNotFoundError,
    );
    await expect(readBranchSetting(caller(other, resolver), settingId)).rejects.toMatchObject({
      code: 'not_found',
    });
    const own = await readBranchSetting(caller(owner, resolver), settingId);
    expect(own.ownerId).toBe(branch.id);

    const revised = await updateBranchSetting(writeDeps(tenant.users.corporate, resolver), {
      id: settingId,
      code: 'calendar',
      name: 'Calendar revised',
      version: created.data.version,
    });
    expect(revised.data).toMatchObject({ version: 2, name: 'Calendar revised' });
    await expect(
      updateBranchSetting(writeDeps(tenant.users.corporate, resolver), {
        id: settingId,
        code: 'calendar',
        name: 'Calendar',
        version: created.data.version,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      status: 409,
      conflict: {
        version: 2,
        changedBy: { type: 'user', displayName: tenant.users.corporate.email },
        server: { id: settingId, name: 'Calendar revised', version: 2 },
      },
    });
    const settingHistory = await withAuditedTransaction(
      database.app,
      authOf(tenant.users.corporate),
      resolver,
      actorOf(tenant.users.corporate),
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'org', entity: 'branch_setting', entityId: settingId, limit: 20 },
          [branch.id],
        ),
    );
    const nameChange = settingHistory.items.find(
      (item) => item.fieldName === 'name' && item.after === 'Calendar revised',
    );
    expect(
      settingHistory.items.some(
        (item) =>
          item.changeSetId === nameChange?.changeSetId &&
          item.fieldName === 'write_outcome' &&
          item.after === 'updated',
      ),
    ).toBe(true);
    expect(
      settingHistory.items.some(
        (item) => item.fieldName === 'write_outcome' && item.after === 'conflict',
      ),
    ).toBe(true);

    const token = await database.issuer.issueAccessToken({
      id: other.id,
      tenantId: other.tenantId,
      email: other.email,
    });
    await asEndpoint(
      database,
      other,
      async ({ tx }) => {
        const hidden = await findBranchSetting(tx, settingId);
        expect(hidden).toBeNull();
        expect(() => requireScopedRow(hidden)).toThrow(ScopedRecordNotFoundError);
      },
      token,
    );

    const foreign = await createTestIssuer();
    const foreignToken = await foreign.issueAccessToken({
      id: other.id,
      tenantId: other.tenantId,
      email: other.email,
    });
    await expect(
      asEndpoint(database, other, async () => undefined, foreignToken),
    ).rejects.toBeInstanceOf(RejectedTestTokenError);
  });

  it('follows a branch move without rewriting branch-owned rows', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const companyA = tenant.companies[0];
    const companyB = tenant.companies[1];
    const branchA = tenant.branches[0];
    const companyUserA = tenant.users.company[0];
    const companyUserB = tenant.users.company[1];
    const branchUser = tenant.users.branch[0];
    if (!companyA || !companyB || !branchA || !companyUserA || !companyUserB || !branchUser) {
      throw new Error('the fixture is missing a company or branch');
    }
    const head = tenant.users.corporate;
    const setting = await createBranchSetting(writeDeps(head, resolver), branchA.id, {
      code: 'calendar',
      name: 'Calendar',
    });
    const settingId = setting.data.id;
    const companyOwned = await createCompanySetting(writeDeps(head, resolver), companyA.id, {
      code: 'hours',
      name: 'Hours',
    });
    const beforeSetting = await withScopedTransaction(database.app, authOf(head), resolver, (tx) =>
      findBranchSetting(tx, settingId),
    );
    const beforeCompany = await withScopedTransaction(database.app, authOf(head), resolver, (tx) =>
      findCompany(tx, companyA.id),
    );
    const beforeCompanySetting = await withScopedTransaction(
      database.app,
      authOf(head),
      resolver,
      (tx) => findCompanySetting(tx, companyOwned.data.id),
    );

    const moved = await moveBranchToCompany(writeDeps(head, resolver), branchA.id, companyB.id, {
      version: 1,
    });
    expect(moved.data.companyId).toBe(companyB.id);
    expect(moved.data.version).toBe(2);

    const afterSetting = await withScopedTransaction(database.app, authOf(head), resolver, (tx) =>
      findBranchSetting(tx, settingId),
    );
    const afterCompany = await withScopedTransaction(database.app, authOf(head), resolver, (tx) =>
      findCompany(tx, companyA.id),
    );
    const afterCompanySetting = await withScopedTransaction(
      database.app,
      authOf(head),
      resolver,
      (tx) => findCompanySetting(tx, companyOwned.data.id),
    );
    expect(afterSetting).toEqual(beforeSetting);
    expect(afterCompany).toEqual(beforeCompany);
    expect(afterCompanySetting).toEqual(beforeCompanySetting);

    expect((await resolver.resolve(authOf(companyUserA))).branchIds).not.toContain(branchA.id);
    expect((await resolver.resolve(authOf(companyUserB))).branchIds).toContain(branchA.id);
    expect(await resolver.resolve(authOf(branchUser))).toEqual({
      branchIds: [branchA.id],
      companyIds: [companyB.id],
    });
    await expect(
      readBranchSetting(caller(companyUserA, resolver), settingId),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(readBranch(caller(companyUserA, resolver), branchA.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect((await readBranchSetting(caller(companyUserB, resolver), settingId)).id).toBe(settingId);
    expect((await readBranch(caller(companyUserB, resolver), branchA.id)).companyId).toBe(
      companyB.id,
    );

    const history = await withAuditedTransaction(
      database.app,
      authOf(head),
      resolver,
      actorOf(head),
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'org', entity: 'branch', entityId: branchA.id, limit: 20 },
          [branchA.id],
        ),
    );
    const moveField = history.items.find(
      (item) =>
        item.fieldName === 'company_id' &&
        item.before === companyA.id &&
        item.after === companyB.id,
    );
    expect(moveField).toBeDefined();
    expect(
      history.items.some(
        (item) =>
          item.changeSetId === moveField?.changeSetId &&
          item.fieldName === 'write_outcome' &&
          item.after === 'updated',
      ),
    ).toBe(true);

    await expect(
      moveBranchToCompany(writeDeps(head, resolver), branchA.id, companyB.id, {
        version: 2,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'companyId', message: 'Choose a different company.' }],
    });
  });

  it('audits legal-company changes and leaves an issued snapshot unchanged', async () => {
    const tenant = home();
    const resolver = orgScopeResolver(database.app);
    const head = tenant.users.corporate;
    const branchA = tenant.branches[0];
    const companyA = tenant.companies[0];
    if (!branchA || !companyA) {
      throw new Error('the fixture is missing a branch');
    }
    const first = legalCompanySchema.parse({
      registeredName: 'Brightwater Industries Ltd',
      registrationNo: 'PV-123',
      taxNo: 'VAT-123',
      registeredAddress: 'Main Branch',
      customsCode: 'CUS-1',
    });
    const updated = await updateLegalCompany(writeDeps(head, resolver), {
      kind: 'branch',
      id: branchA.id,
      version: 1,
      legalCompany: first,
    });
    expect(updated.data.legalCompany).toMatchObject({
      registeredName: 'Brightwater Industries Ltd',
    });
    const capturedAt = new Date('2026-10-26T12:00:00.000Z');
    const snapshot = snapshotLegalCompany({
      source: 'branch',
      sourceId: branchA.id,
      legalCompany: first,
      capturedAt,
    });
    const renamed = { ...first, registeredName: 'Northwind Foods Ltd' };
    await updateLegalCompany(writeDeps(head, resolver), {
      kind: 'branch',
      id: branchA.id,
      version: 2,
      legalCompany: renamed,
    });
    expect(snapshot.legalCompany.registeredName).toBe('Brightwater Industries Ltd');
    const latest = await readBranch(caller(head, resolver), branchA.id);
    expect(latest.legalCompany?.registeredName).toBe('Northwind Foods Ltd');
    expect(latest.version).toBe(3);

    let conflict: unknown;
    try {
      await updateLegalCompany(writeDeps(head, resolver), {
        kind: 'branch',
        id: branchA.id,
        version: 2,
        legalCompany: first,
      });
    } catch (error) {
      conflict = error;
    }
    expect(conflict).toBeInstanceOf(WriteError);
    expect(conflict).toMatchObject({
      code: 'WRITE-003',
      status: 409,
      conflict: {
        version: 3,
        changedBy: { type: 'user', displayName: head.email },
        changedAt: latest.updatedAt.toISOString(),
        server: {
          id: branchA.id,
          kind: 'branch',
          version: 3,
          legalCompany: { registeredName: 'Northwind Foods Ltd' },
        },
      },
    });
    expect((await readBranch(caller(head, resolver), branchA.id)).version).toBe(3);

    await updateLegalCompany(writeDeps(head, resolver), {
      kind: 'company',
      id: companyA.id,
      version: 1,
      legalCompany: first,
    });
    const branchHistory = await withAuditedTransaction(
      database.app,
      authOf(head),
      resolver,
      actorOf(head),
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'org', entity: 'branch', entityId: branchA.id, limit: 20 },
          [branchA.id],
        ),
    );
    const legalField = branchHistory.items.find(
      (item) => item.fieldName === 'legal_company' && item.before === null,
    );
    expect(legalField).toBeDefined();
    expect(
      branchHistory.items.some(
        (item) =>
          item.changeSetId === legalField?.changeSetId &&
          item.fieldName === 'write_outcome' &&
          item.after === 'updated',
      ),
    ).toBe(true);
    expect(
      branchHistory.items.some(
        (item) => item.fieldName === 'write_outcome' && item.after === 'conflict',
      ),
    ).toBe(true);
    const companyHistory = await withAuditedTransaction(
      database.app,
      authOf(head),
      resolver,
      actorOf(head),
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'org', entity: 'company', entityId: companyA.id, limit: 20 },
          [],
        ),
    );
    expect(companyHistory.items.some((item) => item.fieldName === 'legal_company')).toBe(true);
    expect(companyHistory.items.every((item) => item.branchId === null)).toBe(true);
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

function actorOf(user: SeededUser): AuditActor {
  return { type: 'user', id: user.id, label: user.email };
}

function caller(user: SeededUser, resolver: ScopeResolver): OrgCaller {
  return { db: database.app, auth: authOf(user), resolver };
}

function writeDeps(user: SeededUser, resolver: ScopeResolver): OrgWriteDeps {
  return {
    db: database.app,
    catalogue,
    resolver,
    auth: authOf(user),
    granted: new Set(),
    actor: actorOf(user),
  };
}

function stampFor(user: SeededUser, version = 1): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: new Date(), version };
}

function stampOf(tenant: SeededTenant, version = 1): WriteStamp {
  return stampFor(tenant.users.corporate, version);
}

function branchSettingSubject(): TenantIsolationSubject {
  return {
    name: 'org.branch_setting',
    schema: 'org',
    table: 'branch_setting',
    ownership: 'branch',
    async insertOwn(tx, tenant) {
      const branch = tenant.branches[0];
      const companyRow =
        tenant.companies.find((item) => item.id === branch?.companyId) ?? tenant.companies[0];
      if (!branch || !companyRow) {
        throw new Error('the fixture needs a branch');
      }
      await insertCompany(tx, {
        id: companyRow.id,
        code: `${tenant.code}-company`,
        name: companyRow.name,
        stamp: stampOf(tenant),
      });
      await insertBranch(tx, {
        id: branch.id,
        companyId: companyRow.id,
        code: `${tenant.code}-branch`,
        name: branch.name,
        stamp: stampOf(tenant),
      });
      const row = await insertBranchSetting(tx, {
        id: uuidv7(),
        branchId: branch.id,
        code: tenant.code,
        name: tenant.name,
        stamp: stampOf(tenant),
      });
      return row.id;
    },
    readById: (tx, id) => findBranchSetting(tx, id),
    updateById: (tx, id) => bumpBranchSetting(tx, id),
    async insertForeign(tx, actor, victim) {
      const companyId = uuidv7();
      const branchId = uuidv7();
      await insertCompany(tx, {
        id: companyId,
        code: 'fk-company',
        name: 'FK',
        stamp: stampOf(actor),
      });
      await insertBranch(tx, {
        id: branchId,
        companyId,
        code: 'fk-branch',
        name: 'FK',
        stamp: stampOf(actor),
      });
      await insertBranchSetting(tx, {
        id: uuidv7(),
        branchId: branchId,
        code: 'foreign',
        name: 'Foreign',
        stamp: stampOf(victim),
      });
    },
  };
}

function companySettingSubject(): TenantIsolationSubject {
  return {
    name: 'org.company_setting',
    schema: 'org',
    table: 'company_setting',
    ownership: 'company',
    async insertOwn(tx, tenant) {
      const companyRow = tenant.companies[0];
      if (!companyRow) {
        throw new Error('the fixture needs a company');
      }
      await insertCompany(tx, {
        id: companyRow.id,
        code: `${tenant.code}-company`,
        name: companyRow.name,
        stamp: stampOf(tenant),
      });
      const row = await insertCompanySetting(tx, {
        id: uuidv7(),
        companyId: companyRow.id,
        code: tenant.code,
        name: tenant.name,
        stamp: stampOf(tenant),
      });
      return row.id;
    },
    readById: (tx, id) => findCompanySetting(tx, id),
    updateById: (tx, id) => bumpCompanySetting(tx, id),
    async insertForeign(tx, actor, victim) {
      const companyId = uuidv7();
      await insertCompany(tx, {
        id: companyId,
        code: 'fk-company',
        name: 'FK',
        stamp: stampOf(actor),
      });
      await insertCompanySetting(tx, {
        id: uuidv7(),
        companyId,
        code: 'foreign',
        name: 'Foreign',
        stamp: stampOf(victim),
      });
    },
  };
}

function companySubject(): TenantIsolationSubject {
  return {
    name: 'org.company',
    schema: 'org',
    table: 'company',
    ownership: 'tenant',
    async insertOwn(tx, tenant) {
      const row = await insertCompany(tx, {
        id: uuidv7(),
        code: tenant.code,
        name: tenant.name,
        stamp: stampOf(tenant),
      });
      return row.id;
    },
    readById: (tx, id) => findCompany(tx, id),
    updateById: (tx, id) => bumpCompany(tx, id),
    async insertForeign(tx, _actor, victim) {
      await insertCompany(tx, {
        id: uuidv7(),
        code: 'foreign',
        name: 'Foreign',
        stamp: stampOf(victim),
      });
    },
  };
}

function branchSubject(): TenantIsolationSubject {
  return {
    name: 'org.branch',
    schema: 'org',
    table: 'branch',
    ownership: 'tenant',
    async insertOwn(tx, tenant) {
      const companyRow = tenant.companies[0];
      if (!companyRow) {
        throw new Error('the fixture needs a company');
      }
      await insertCompany(tx, {
        id: companyRow.id,
        code: `${tenant.code}-company`,
        name: companyRow.name,
        stamp: stampOf(tenant),
      });
      const row = await insertBranch(tx, {
        id: uuidv7(),
        companyId: companyRow.id,
        code: tenant.code,
        name: tenant.name,
        stamp: stampOf(tenant),
      });
      return row.id;
    },
    readById: (tx, id) => findBranch(tx, id),
    updateById: (tx, id) => bumpBranch(tx, id),
    async insertForeign(tx, actor, victim) {
      const companyId = uuidv7();
      await insertCompany(tx, {
        id: companyId,
        code: 'fk-company',
        name: 'FK',
        stamp: stampOf(actor),
      });
      await insertBranch(tx, {
        id: uuidv7(),
        companyId,
        code: 'foreign',
        name: 'Foreign',
        stamp: stampOf(victim),
      });
    },
  };
}

async function bumpBranchSetting(tx: AppDatabase, id: string): Promise<number> {
  const current = await findBranchSetting(tx, id);
  if (!current) {
    return 0;
  }
  const updated = await tx
    .update(branchSetting)
    .set({ name: 'touched', version: current.version + 1, updatedAt: new Date() })
    .where(and(eq(branchSetting.id, current.id), eq(branchSetting.version, current.version)))
    .returning({ id: branchSetting.id });
  return updated.length;
}

async function bumpCompanySetting(tx: AppDatabase, id: string): Promise<number> {
  const current = await findCompanySetting(tx, id);
  if (!current) {
    return 0;
  }
  const updated = await tx
    .update(companySetting)
    .set({ name: 'touched', version: current.version + 1, updatedAt: new Date() })
    .where(and(eq(companySetting.id, current.id), eq(companySetting.version, current.version)))
    .returning({ id: companySetting.id });
  return updated.length;
}

async function bumpCompany(tx: AppDatabase, id: string): Promise<number> {
  const current = await findCompany(tx, id);
  if (!current) {
    return 0;
  }
  const updated = await tx
    .update(company)
    .set({ name: 'touched', version: current.version + 1, updatedAt: new Date() })
    .where(and(eq(company.id, current.id), eq(company.version, current.version)))
    .returning({ id: company.id });
  return updated.length;
}

async function bumpBranch(tx: AppDatabase, id: string): Promise<number> {
  const current = await findBranch(tx, id);
  if (!current) {
    return 0;
  }
  const updated = await tx
    .update(branch)
    .set({ name: 'touched', version: current.version + 1, updatedAt: new Date() })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  return updated.length;
}
