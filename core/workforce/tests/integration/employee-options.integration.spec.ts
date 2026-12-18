import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  branchEdit,
  branchSave,
  companyEdit,
  companySave,
  createBranch,
  createCompany,
  createUnit,
  orgScopeResolver,
  orgUnitSave,
  setBranchStatus,
  setCompanyStatus,
  type OrgWriteDeps,
} from '@loomtiq/org';
import {
  countingDatabase,
  countingResolver,
  type CountingDatabase,
  type CountingResolver,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { listEmployeeOptions, type WorkforceCaller } from '../../application';
import { authOf, database, home, seedOrg } from './support';

const POOL_SIZE = 2;
/** begin, scope settings, company ids, companies, branch ids, branches, commit. */
const STATEMENTS = 7;
const RESOLVER_CALLS = 1;
const EXTRA_BRANCHES_PER_COMPANY = 9;
/** A company's unit starts on the day the company is created, so a child cannot start before today. */
const ACTIVE_FROM = new Date().toISOString().slice(0, 10);

const orgCatalogue = new PermissionCatalogue();
orgCatalogue.register([branchSave, branchEdit, companySave, companyEdit, orgUnitSave]);
const orgGranted = [branchSave, branchEdit, companySave, companyEdit, orgUnitSave].map(
  permissionKey,
);

const site = {
  address: 'Export Processing Zone',
  latitude: 7.17,
  longitude: 79.88,
  timeZone: 'Asia/Kolkata',
  registeredName: 'Sample Works (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

interface Named {
  id: string;
  code: string;
}

interface Network {
  tenant: SeededTenant;
  /** Sorts before the seeded companies; holds a zone branch, a plain branch and a closed branch. */
  zoned: Named;
  zoneId: string;
  zonedBranch: Named;
  plainBranch: Named;
  first: Named;
  second: Named;
  firstBranch: Named;
  secondBranch: Named;
}

function orgDeps(user: SeededUser): OrgWriteDeps {
  return {
    db: database.app,
    catalogue: orgCatalogue,
    resolver: orgScopeResolver(database.app),
    auth: authOf(user),
    granted: new Set(orgGranted),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

async function addCompany(head: SeededUser, code: string): Promise<Named & { version: number }> {
  const created = await createCompany(orgDeps(head), {
    code,
    name: `Company ${code}`,
    ...site,
  });
  return { id: created.data.id, code, version: created.data.version };
}

async function addBranch(
  head: SeededUser,
  place: { companyId: string; code: string; zoneId?: string },
): Promise<Named & { version: number }> {
  const created = await createBranch(orgDeps(head), {
    ...site,
    code: place.code,
    name: `Branch ${place.code}`,
    companyId: place.companyId,
    activeFrom: ACTIVE_FROM,
    ...(place.zoneId ? { parentUnitId: place.zoneId } : {}),
  });
  return { id: created.data.id, code: place.code, version: created.data.version };
}

async function addZone(head: SeededUser, companyId: string): Promise<string> {
  let parentId = companyId;
  for (const level of ['division', 'region_zone', 'region', 'zone'] as const) {
    const unit = await createUnit(orgDeps(head), {
      level,
      parentId,
      code: `${level}-${uuidv7().slice(-6)}`,
      name: `Sample ${level}`,
      activeFrom: ACTIVE_FROM,
    });
    parentId = unit.data.id;
  }
  return parentId;
}

function seededPair(tenant: SeededTenant): {
  first: Named;
  second: Named;
  firstBranch: Named;
  secondBranch: Named;
} {
  const [first, second] = tenant.companies;
  const firstBranch = tenant.branches.find((item) => item.companyId === first?.id);
  const secondBranch = tenant.branches.find((item) => item.companyId === second?.id);
  if (!first || !second || !firstBranch || !secondBranch) {
    throw new Error('the fixture needs two companies with a branch each');
  }
  return { first, second, firstBranch, secondBranch };
}

/**
 * Three companies in the home tenant: one that sorts first and has a zone, the
 * two seeded ones, and a fourth that is closed. Digits sort before letters in
 * every collation, so the order does not depend on the database's.
 */
async function buildNetwork(): Promise<Network> {
  const tenant = home();
  const head = tenant.users.corporate;
  const zoned = await addCompany(head, '0-zoned');
  const idle = await addCompany(head, 'zz-idle');
  await setCompanyStatus(orgDeps(head), idle.code, { active: false, version: idle.version });
  const zoneId = await addZone(head, zoned.id);
  const zonedBranch = await addBranch(head, { companyId: zoned.id, code: '0-zoned-1', zoneId });
  const plainBranch = await addBranch(head, { companyId: zoned.id, code: '0-zoned-2' });
  const closed = await addBranch(head, { companyId: zoned.id, code: '0-zoned-9' });
  await setBranchStatus(orgDeps(head), closed.code, { active: false, version: closed.version });
  return { tenant, zoned, zoneId, zonedBranch, plainBranch, ...seededPair(tenant) };
}

function idsOf(rows: readonly { id: string }[]): string[] {
  return rows.map((row) => row.id);
}

function userAt(users: readonly SeededUser[], index: number): SeededUser {
  const user = users[index];
  if (!user) {
    throw new Error(`the fixture needs user ${index + 1}`);
  }
  return user;
}

describe('employee form options', () => {
  let counting: CountingDatabase;
  let resolver: CountingResolver;

  const callerFor = (auth: VerifiedAuthContext): WorkforceCaller => ({
    db: counting.db,
    auth,
    resolver: resolver.resolver,
  });

  beforeEach(async () => {
    await seedOrg();
    counting = countingDatabase(database.appUrl, POOL_SIZE);
    resolver = countingResolver(orgScopeResolver(database.app));
  });

  afterEach(async () => {
    await counting.end();
  });

  it('PERF-F06 TC1 options equal the old answer', async () => {
    const net = await buildNetwork();

    const options = await listEmployeeOptions(callerFor(authOf(net.tenant.users.corporate)));

    expect(idsOf(options.companies)).toEqual([net.zoned.id, net.first.id, net.second.id]);
    expect(options.branches.map((row) => [row.id, row.companyId, row.code])).toEqual([
      [net.zonedBranch.id, net.zoned.id, net.zonedBranch.code],
      [net.plainBranch.id, net.zoned.id, net.plainBranch.code],
      [net.firstBranch.id, net.first.id, net.firstBranch.code],
      [net.secondBranch.id, net.second.id, net.secondBranch.code],
    ]);
    expect(Object.keys(options.companies[0] ?? {}).sort()).toEqual(['code', 'id', 'name']);
    expect(Object.keys(options.branches[0] ?? {}).sort()).toEqual([
      'code',
      'companyId',
      'id',
      'name',
    ]);
  });

  it.each([
    {
      level: 'company',
      auth: (net: Network) => authOf(userAt(net.tenant.users.company, 0)),
      companies: (net: Network) => [net.first.id],
      branches: (net: Network) => [net.firstBranch.id],
    },
    {
      level: 'branch',
      auth: (net: Network) => authOf(userAt(net.tenant.users.branch, 0)),
      companies: (net: Network) => [net.first.id],
      branches: (net: Network) => [net.firstBranch.id],
    },
    {
      level: 'unit',
      auth: (net: Network): VerifiedAuthContext => ({
        tenantId: net.tenant.id,
        userId: net.tenant.users.corporate.id,
        assignment: { level: 'unit', unitId: net.zoneId },
      }),
      companies: (net: Network) => [net.zoned.id],
      branches: (net: Network) => [net.zonedBranch.id],
    },
  ])(
    'PERF-F06 TC2 a $level caller gets the options in scope',
    async ({ auth, companies, branches }) => {
      const net = await buildNetwork();

      const options = await listEmployeeOptions(callerFor(auth(net)));

      expect(idsOf(options.companies)).toEqual(companies(net));
      expect(idsOf(options.branches)).toEqual(branches(net));
    },
  );

  it('PERF-F06 TC3 an empty scope lists nothing', async () => {
    const tenant = home();
    const auth: VerifiedAuthContext = {
      tenantId: tenant.id,
      userId: tenant.users.corporate.id,
      assignment: { level: 'unit', unitId: uuidv7() },
    };

    const options = await listEmployeeOptions(callerFor(auth));

    expect(options).toEqual({ companies: [], branches: [] });
  });

  it('PERF-F06 TC4 options cost one transaction', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const seeded = seededPair(tenant);
    const third = await addCompany(head, 'third');
    for (const code of ['third-1', 'third-2', 'third-3', 'third-4']) {
      await addBranch(head, { companyId: third.id, code });
    }
    counting.reset();
    resolver.reset();

    const options = await listEmployeeOptions(callerFor(authOf(head)));

    expect(idsOf(options.companies).sort()).toEqual(
      [seeded.first.id, seeded.second.id, third.id].sort(),
    );
    expect(options.branches).toHaveLength(6);
    expect(resolver.calls()).toBe(RESOLVER_CALLS);
    expect(counting.statements()).toBe(STATEMENTS);
  });

  it('PERF-F06 TC5 options cost the same for any number of branches', async () => {
    const tenant = home();
    const head = tenant.users.corporate;
    const seeded = seededPair(tenant);
    const third = await addCompany(head, 'third');
    await addBranch(head, { companyId: third.id, code: 'third-1' });
    const companyIds = [seeded.first.id, seeded.second.id, third.id];
    const measure = async () => {
      counting.reset();
      resolver.reset();
      const options = await listEmployeeOptions(callerFor(authOf(head)));
      return { options, statements: counting.statements(), calls: resolver.calls() };
    };

    const small = await measure();
    for (const [index, companyId] of companyIds.entries()) {
      for (let offset = 0; offset < EXTRA_BRANCHES_PER_COMPANY; offset += 1) {
        await addBranch(head, { companyId, code: `extra-${index}-${offset}` });
      }
    }
    const large = await measure();

    expect(small.options.branches).toHaveLength(3);
    expect(large.options.branches).toHaveLength(3 + companyIds.length * EXTRA_BRANCHES_PER_COMPANY);
    expect([small.calls, large.calls]).toEqual([RESOLVER_CALLS, RESOLVER_CALLS]);
    expect([small.statements, large.statements]).toEqual([STATEMENTS, STATEMENTS]);
  });
});
