import { eq } from 'drizzle-orm';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  applyOrgSeed,
  countingDatabase,
  countingResolver,
  useTestDatabase,
  type CountingDatabase,
  type CountingResolver,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import type { UnitLevel } from '@loomtiq/contracts';
import type { WriteStamp } from '@loomtiq/write';
import { listCompaniesWithActiveBranches, type OrgCaller } from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { ensureCompanyUnit, placeBranch } from '../../application/unit-sync';
import { branch as branchTable, company as companyTable } from '../../infra/schema';
import { insertBranch, insertCompany } from '../../infra/repository';
import { insertLink, insertUnit } from '../../infra/unit-repository';

const database = useTestDatabase();

const START = '2020-01-01';
const NOW = new Date('2026-12-10T12:00:00Z');
const POOL_SIZE = 2;
/** begin, scope settings, company ids, companies, branch ids, branches, commit. */
const STATEMENTS = 7;
const BULK_COMPANIES = 3;
const BULK_BRANCHES = 30;

interface Network {
  tenant: SeededTenant;
  /** Active, with the seeded branch, an earlier-sorting branch and a closed branch. */
  first: { id: string; code: string };
  /** Active, with its seeded branch only. */
  second: { id: string; code: string };
  seededBranch: { id: string; code: string };
  earlyBranch: { id: string; code: string };
  secondBranch: { id: string; code: string };
  /** The zone that holds only the early branch. */
  zoneId: string;
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: NOW, version: 1 };
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function inTenant<T>(tenant: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withTenantTransaction(
    database.app,
    { tenantId: tenant.id, userId: tenant.users.corporate.id, branchIds: [], companyIds: [] },
    run,
  );
}

function tenantAt(index: number): SeededTenant {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`the fixture needs tenant ${index + 1}`);
  }
  return tenant;
}

async function build(): Promise<Network> {
  const tenant = tenantAt(0);
  const [first, second] = tenant.companies;
  const seededBranch = tenant.branches.find((item) => item.companyId === first?.id);
  const secondBranch = tenant.branches.find((item) => item.companyId === second?.id);
  if (!first || !second || !seededBranch || !secondBranch) {
    throw new Error('the fixture needs two companies with a branch each');
  }
  const stamp = stampOf(tenant.users.corporate);
  const early = { id: uuidv7(), code: '0-early' }; // digits sort before the fixture's letter codes in every collation
  const closed = { id: uuidv7(), code: `${first.code}-9` };
  const idle = { id: uuidv7(), code: 'zz-idle' };
  const idleBranch = { id: uuidv7(), code: 'zz-idle-1' };
  const ids = { division: uuidv7(), regionZone: uuidv7(), region: uuidv7(), zone: uuidv7() };
  await inTenant(tenant, async (tx) => {
    await insertBranch(tx, { ...early, companyId: first.id, name: 'Early', stamp });
    await insertBranch(tx, { ...closed, companyId: first.id, name: 'Closed', stamp });
    await insertCompany(tx, { ...idle, name: 'Idle', stamp });
    await insertBranch(tx, { ...idleBranch, companyId: idle.id, name: 'Idle one', stamp });
    await tx.update(branchTable).set({ active: false }).where(eq(branchTable.id, closed.id));
    await tx.update(companyTable).set({ active: false }).where(eq(companyTable.id, idle.id));

    const unit = async (id: string, level: UnitLevel, parent: { id: string; level: UnitLevel }) => {
      await insertUnit(tx, {
        id,
        level,
        code: id.slice(-8),
        name: `Unit ${id.slice(-4)}`,
        hidden: false,
        activeFrom: START,
        stamp,
      });
      await insertLink(tx, {
        id: uuidv7(),
        childId: id,
        childLevel: level,
        parentId: parent.id,
        parentLevel: parent.level,
        validFrom: START,
        stamp,
      });
    };
    await ensureCompanyUnit(tx, first.id, stamp);
    await unit(ids.division, 'division', { id: first.id, level: 'company' });
    await unit(ids.regionZone, 'region_zone', { id: ids.division, level: 'division' });
    await unit(ids.region, 'region', { id: ids.regionZone, level: 'region_zone' });
    await unit(ids.zone, 'zone', { id: ids.region, level: 'region' });
    await placeBranch(tx, early.id, stamp, { zoneId: ids.zone, activeFrom: START });
  });
  return {
    tenant,
    first,
    second,
    seededBranch,
    earlyBranch: early,
    secondBranch,
    zoneId: ids.zone,
  };
}

async function addBulk(tenant: SeededTenant): Promise<void> {
  const stamp = stampOf(tenant.users.corporate);
  await inTenant(tenant, async (tx) => {
    for (let index = 0; index < BULK_COMPANIES; index += 1) {
      const companyId = uuidv7();
      await insertCompany(tx, {
        id: companyId,
        code: `bulk-${index}`,
        name: `Bulk ${index}`,
        stamp,
      });
      for (let offset = 0; offset < BULK_BRANCHES / BULK_COMPANIES; offset += 1) {
        await insertBranch(tx, {
          id: uuidv7(),
          companyId,
          code: `bulk-${index}-${offset}`,
          name: `Bulk ${index} ${offset}`,
          stamp,
        });
      }
    }
  });
}

function userAt(users: readonly SeededUser[], index: number): SeededUser {
  const user = users[index];
  if (!user) {
    throw new Error(`the fixture needs user ${index + 1}`);
  }
  return user;
}

function idsOf(rows: readonly { id: string }[]): string[] {
  return rows.map((row) => row.id);
}

describe('companies with their active branches', () => {
  let counting: CountingDatabase;
  let resolver: CountingResolver;
  let net: Network;

  const callerFor = (auth: VerifiedAuthContext): OrgCaller => ({
    db: counting.db,
    auth,
    resolver: resolver.resolver,
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    net = await build();
    counting = countingDatabase(database.appUrl, POOL_SIZE);
    resolver = countingResolver(orgScopeResolver(database.app, { now: () => NOW }));
  });

  afterEach(async () => {
    await counting.end();
  });

  it('PERF-F05 TC1 active companies and branches in code order', async () => {
    const result = await listCompaniesWithActiveBranches(
      callerFor(authOf(net.tenant.users.corporate)),
    );

    expect(idsOf(result.companies)).toEqual([net.first.id, net.second.id]);
    expect(result.branches.map((row) => [row.id, row.companyId])).toEqual([
      [net.earlyBranch.id, net.first.id],
      [net.seededBranch.id, net.first.id],
      [net.secondBranch.id, net.second.id],
    ]);
  });

  it.each([
    {
      level: 'company',
      auth: () => authOf(userAt(net.tenant.users.company, 0)),
      companies: () => [net.first.id],
      branches: () => [net.earlyBranch.id, net.seededBranch.id],
    },
    {
      level: 'branch',
      auth: () => authOf(userAt(net.tenant.users.branch, 0)),
      companies: () => [net.first.id],
      branches: () => [net.seededBranch.id],
    },
    {
      level: 'unit',
      auth: (): VerifiedAuthContext => ({
        tenantId: net.tenant.id,
        userId: net.tenant.users.corporate.id,
        assignment: { level: 'unit', unitId: net.zoneId },
      }),
      companies: () => [net.first.id],
      branches: () => [net.earlyBranch.id],
    },
  ])(
    'PERF-F05 TC2 a $level caller gets the one company and the branches in scope',
    async ({ auth, companies, branches }) => {
      const result = await listCompaniesWithActiveBranches(callerFor(auth()));

      expect(idsOf(result.companies)).toEqual(companies());
      expect(idsOf(result.branches)).toEqual(branches());
    },
  );

  it('PERF-F05 TC3 an empty scope lists nothing', async () => {
    const auth: VerifiedAuthContext = {
      tenantId: net.tenant.id,
      userId: net.tenant.users.corporate.id,
      assignment: { level: 'unit', unitId: uuidv7() },
    };

    const result = await listCompaniesWithActiveBranches(callerFor(auth));

    expect(result).toEqual({ companies: [], branches: [] });
  });

  it('PERF-F05 TC4 another tenant sees none of these rows', async () => {
    const away = tenantAt(1);

    const result = await listCompaniesWithActiveBranches(callerFor(authOf(away.users.corporate)));

    const awayCompanies = away.companies.map((item) => item.id);
    const awayBranches = away.branches.map((item) => item.id);
    expect(idsOf(result.companies).sort()).toEqual([...awayCompanies].sort());
    expect(idsOf(result.branches).sort()).toEqual([...awayBranches].sort());
  });

  it('PERF-F05 TC5 the read costs the same for any number of branches', async () => {
    const measure = async (auth: VerifiedAuthContext) => {
      counting.reset();
      resolver.reset();
      const result = await listCompaniesWithActiveBranches(callerFor(auth));
      return { result, statements: counting.statements(), calls: resolver.calls() };
    };

    const small = await measure(authOf(userAt(net.tenant.users.branch, 0)));
    await addBulk(net.tenant);
    const large = await measure(authOf(net.tenant.users.corporate));

    expect(small.result.branches).toHaveLength(1);
    expect(large.result.companies).toHaveLength(2 + BULK_COMPANIES);
    expect(large.result.branches).toHaveLength(3 + BULK_BRANCHES);
    expect([small.calls, large.calls]).toEqual([1, 1]);
    expect([small.statements, large.statements]).toEqual([STATEMENTS, STATEMENTS]);
  });
});
