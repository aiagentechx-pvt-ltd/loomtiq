import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { ScopedRecordNotFoundError, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  applyOrgSeed,
  countingDatabase,
  countingResolver,
  useTestDatabase,
  type CountingDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import type { UnitLevel } from '@loomtiq/contracts';
import type { WriteStamp } from '@loomtiq/write';
import {
  readBranch,
  readBranchNames,
  unitPathAsOf,
  type BranchNameRecord,
  type OrgCaller,
} from '../../index';
import { orgScopeResolver } from '../../application/scope-resolver';
import { branchTimeZone } from '../../application/branch-time-zone';
import {
  plainDateIn,
  placeBranch,
  ensureCompanyUnit,
  replacePlacement,
} from '../../application/unit-sync';
import { insertBranch } from '../../infra/repository';
import { insertLink, insertUnit } from '../../infra/unit-repository';

const database = useTestDatabase();

const START = '2020-01-01';
const NOW = new Date('2026-11-22T12:00:00Z');
/** At this instant it is 23 November at Kolkata and 22 November at New York. */
const SPLIT_DATE_NOW = new Date('2026-11-22T20:00:00Z');
const TOMORROW = '2026-11-23';

type DivisionKind = { code: string; name: string } | 'hidden';

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  await applyOrgSeed(database.adminUrl, database.fixture);
});

function tenantOne(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

function companyOf(tenant: SeededTenant): string {
  const company = tenant.companies[0];
  if (!company) {
    throw new Error('the fixture needs a company');
  }
  return company.id;
}

function stampOf(tenant: SeededTenant, at: Date = NOW): WriteStamp {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at, version: 1 };
}

function corporateAuth(tenant: SeededTenant): VerifiedAuthContext {
  const user = tenant.users.corporate;
  return { tenantId: tenant.id, userId: user.id, assignment: { level: 'corporate' } };
}

function callerOf(tenant: SeededTenant, db: AppDatabase = database.app): OrgCaller {
  return { db, auth: corporateAuth(tenant), resolver: orgScopeResolver(db) };
}

function inTenant<T>(tenant: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withTenantTransaction(
    database.app,
    { tenantId: tenant.id, userId: tenant.users.corporate.id, branchIds: [], companyIds: [] },
    run,
  );
}

/**
 * A division, then a region zone, region and zone under it, each linked from `START`. Returns the
 * zone to place branches under. A hidden division has no code, like a company's default path.
 */
async function addPath(
  tx: AppDatabase,
  tenant: SeededTenant,
  division: DivisionKind,
): Promise<string> {
  const companyId = companyOf(tenant);
  const stamp = stampOf(tenant);
  await ensureCompanyUnit(tx, companyId, stamp);
  const levels: UnitLevel[] = ['division', 'region_zone', 'region', 'zone'];
  let parent: { id: string; level: UnitLevel } = { id: companyId, level: 'company' };
  for (const level of levels) {
    const id = uuidv7();
    const shown =
      level === 'division' ? division : { code: id.slice(-8), name: `Unit ${id.slice(-4)}` };
    await insertUnit(tx, {
      id,
      level,
      code: shown === 'hidden' ? null : shown.code,
      name: shown === 'hidden' ? null : shown.name,
      hidden: shown === 'hidden',
      activeFrom: START,
      defaultFor: shown === 'hidden' ? parent.id : null,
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
    parent = { id, level };
  }
  return parent.id;
}

async function addBranch(
  tx: AppDatabase,
  tenant: SeededTenant,
  input: { code: string; zoneId: string; timeZone?: string },
): Promise<string> {
  const id = uuidv7();
  const stamp = stampOf(tenant);
  await insertBranch(tx, {
    id,
    companyId: companyOf(tenant),
    code: input.code,
    name: `Branch ${input.code}`,
    timeZone: input.timeZone ?? null,
    stamp,
  });
  await placeBranch(tx, id, stamp, { zoneId: input.zoneId, activeFrom: START });
  return id;
}

/** The old way: one `readBranch` and one `unitPathAsOf` per branch, and the division rule of the host. */
async function oneAtATime(
  caller: OrgCaller,
  branchId: string,
  now: Date,
): Promise<BranchNameRecord> {
  const row = await readBranch(caller, branchId);
  const path = await unitPathAsOf(caller, branchId, plainDateIn(branchTimeZone(row), now));
  const division = path.find((node) => node.level === 'division' && !node.hidden);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    active: row.active,
    division: division?.code && division.name ? { id: division.id, name: division.name } : null,
  };
}

async function oldAnswers(
  caller: OrgCaller,
  branchIds: readonly string[],
  now: Date,
): Promise<BranchNameRecord[]> {
  const answers: BranchNameRecord[] = [];
  for (const id of branchIds) {
    answers.push(await oneAtATime(caller, id, now));
  }
  return answers;
}

/** Five branches of one company: the first two under division D1, the rest under a hidden one. */
async function buildFive(tenant: SeededTenant): Promise<string[]> {
  return inTenant(tenant, async (tx) => {
    const shown = await addPath(tx, tenant, { code: 'D1', name: 'Division One' });
    const hidden = await addPath(tx, tenant, 'hidden');
    return [
      await addBranch(tx, tenant, { code: 'N1', zoneId: shown }),
      await addBranch(tx, tenant, { code: 'N2', zoneId: shown }),
      await addBranch(tx, tenant, { code: 'N3', zoneId: hidden }),
      await addBranch(tx, tenant, { code: 'N4', zoneId: hidden }),
      await addBranch(tx, tenant, { code: 'N5', zoneId: hidden }),
    ];
  });
}

describe('PERF-F01 readBranchNames', () => {
  it('PERF-F01 TC1 names and divisions equal the one-at-a-time reads', async () => {
    const tenant = tenantOne();
    const ids = await buildFive(tenant);
    const caller = callerOf(tenant);
    const shuffled = [ids[3], ids[0], ids[4], ids[1], ids[2]].flatMap((id) => (id ? [id] : []));

    const names = await readBranchNames(caller, shuffled, () => NOW);

    expect(names.map((record) => record.id)).toEqual(shuffled);
    expect(names).toEqual(await oldAnswers(caller, shuffled, NOW));
    const withDivision = names.filter((record) => record.division !== null);
    expect(withDivision.map((record) => record.code)).toEqual(['N1', 'N2']);
    expect(withDivision.every((record) => record.division?.name === 'Division One')).toBe(true);
  });

  it.each([
    {
      label: 'a division link that starts tomorrow',
      place: async (tx: AppDatabase, tenant: SeededTenant) => {
        const hiddenZone = await addPath(tx, tenant, 'hidden');
        const laterZone = await addPath(tx, tenant, { code: 'D9', name: 'Division Nine' });
        const id = await addBranch(tx, tenant, { code: 'F1', zoneId: hiddenZone });
        await replacePlacement(
          tx,
          { id, level: 'branch' },
          { id: laterZone, level: 'zone' },
          TOMORROW,
          stampOf(tenant),
        );
        return id;
      },
    },
    {
      label: 'a hidden default division',
      place: async (tx: AppDatabase, tenant: SeededTenant) =>
        addBranch(tx, tenant, { code: 'F2', zoneId: await addPath(tx, tenant, 'hidden') }),
    },
    {
      label: 'a division with an empty code',
      place: async (tx: AppDatabase, tenant: SeededTenant) =>
        addBranch(tx, tenant, {
          code: 'F3',
          zoneId: await addPath(tx, tenant, { code: '', name: 'Nameless Division' }),
        }),
    },
  ])('PERF-F01 TC2 $label gives the same division as the old path', async ({ place }) => {
    const tenant = tenantOne();
    const caller = callerOf(tenant);
    const branchId = await inTenant(tenant, (tx) => place(tx, tenant));

    const names = await readBranchNames(caller, [branchId], () => NOW);

    expect(names[0]?.division).toBeNull();
    expect(names).toEqual(await oldAnswers(caller, [branchId], NOW));
  });

  it('PERF-F01 TC3 each branch is judged on its own business date', async () => {
    const tenant = tenantOne();
    const caller = callerOf(tenant);
    const { kolkata, newYork, later } = await inTenant(tenant, async (tx) => {
      const first = await addPath(tx, tenant, { code: 'D1', name: 'Division One' });
      const second = await addPath(tx, tenant, { code: 'D2', name: 'Division Two' });
      const kolkataId = await addBranch(tx, tenant, {
        code: 'K1',
        zoneId: first,
        timeZone: 'Asia/Kolkata',
      });
      const newYorkId = await addBranch(tx, tenant, {
        code: 'Y1',
        zoneId: first,
        timeZone: 'America/New_York',
      });
      for (const id of [kolkataId, newYorkId]) {
        await replacePlacement(
          tx,
          { id, level: 'branch' },
          { id: second, level: 'zone' },
          TOMORROW,
          stampOf(tenant, SPLIT_DATE_NOW),
        );
      }
      return { kolkata: kolkataId, newYork: newYorkId, later: 'Division Two' };
    });

    const names = await readBranchNames(caller, [kolkata, newYork], () => SPLIT_DATE_NOW);

    expect(names.map((record) => record.division?.name)).toEqual([later, 'Division One']);
    expect(names).toEqual(await oldAnswers(caller, [kolkata, newYork], SPLIT_DATE_NOW));
  });

  it('PERF-F01 TC4 an id outside the caller scope is not found', async () => {
    const tenant = tenantOne();
    const other = database.fixture.tenants[1];
    const sibling = tenant.users.branch[1];
    const ownBranch = tenant.branches[0];
    const otherTenantBranch = other?.branches[0];
    if (!sibling || !ownBranch || !otherTenantBranch) {
      throw new Error('the fixture needs two branch users and a second tenant');
    }
    const branchCaller: OrgCaller = {
      db: database.app,
      auth: { tenantId: tenant.id, userId: sibling.id, assignment: sibling.assignment },
      resolver: orgScopeResolver(database.app),
    };

    await expect(readBranchNames(branchCaller, [ownBranch.id], () => NOW)).rejects.toBeInstanceOf(
      ScopedRecordNotFoundError,
    );
    await expect(
      readBranchNames(callerOf(tenant), [ownBranch.id, otherTenantBranch.id], () => NOW),
    ).rejects.toBeInstanceOf(ScopedRecordNotFoundError);
  });

  it('PERF-F01 TC5 five branches cost the same as one', async () => {
    const tenant = tenantOne();
    const ids = await buildFive(tenant);
    const resolver = countingResolver(orgScopeResolver(counting.db));
    const caller: OrgCaller = {
      db: counting.db,
      auth: corporateAuth(tenant),
      resolver: resolver.resolver,
    };
    const first = ids[0];
    if (!first) {
      throw new Error('the five branches were not built');
    }

    await readBranchNames(caller, [first], () => NOW);
    const oneResolves = resolver.calls();
    const oneStatements = counting.statements();
    resolver.reset();
    counting.reset();
    const names = await readBranchNames(caller, ids, () => NOW);

    expect(names).toHaveLength(5);
    expect(oneResolves).toBe(1);
    expect(resolver.calls()).toBe(1);
    expect(counting.statements()).toBe(oneStatements);
  });

  it('PERF-F01 TC6 an empty list opens no transaction', async () => {
    const tenant = tenantOne();
    const resolver = countingResolver(orgScopeResolver(counting.db));
    counting.reset();
    const caller: OrgCaller = {
      db: counting.db,
      auth: corporateAuth(tenant),
      resolver: resolver.resolver,
    };

    expect(await readBranchNames(caller, [], () => NOW)).toEqual([]);

    expect(resolver.calls()).toBe(0);
    expect(counting.statements()).toBe(0);
  });
});
