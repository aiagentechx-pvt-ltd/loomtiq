import { eq, inArray } from 'drizzle-orm';
import { assertAssignmentInScope } from '@loomtiq/auth';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  applyOrgSeed,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import type { UnitLevel } from '@loomtiq/contracts';
import { listBranches } from '../../application/branch';
import { listCompanies, readCompanyByCode, readCompanyWhereUsed } from '../../application/company';
import { assignableScopeUnits } from '../../application/scope-units';
import { orgScopeResolver } from '../../application/scope-resolver';
import {
  ensureCompanyUnit,
  placeBranch,
  relinkBranchToCompany,
  replacePlacement,
} from '../../application/unit-sync';
import { branch as branchTable, branchSetting, companySetting } from '../../infra/schema';
import { insertBranch, insertBranchSetting, insertCompanySetting } from '../../infra/repository';
import { insertLink, insertUnit, setUnitInactiveFrom } from '../../infra/unit-repository';

/**
 * ADR-0017 spike items 3 and 4: a regional (RO) user is served by row-level security on
 * company and branch ids alone, and a reorganisation reaches the user's branch set on the first
 * request after its effective date, with nothing cached.
 */

const database = useTestDatabase();

const START = '2020-01-01';
const NOW = new Date('2026-11-22T12:00:00Z');

interface Network {
  tenant: SeededTenant;
  companyA: string;
  companyB: string;
  /** Two branches of company A under region one. */
  inFirstRegion: readonly string[];
  /** Two branches of company A under region two. */
  inSecondRegion: readonly string[];
  /** The one branch of company B. It sits under no region of company A. */
  outsideCompany: string;
  regionOne: string;
  regionTwo: string;
  zoneOne: string;
  /** The zone of region two. */
  zoneThree: string;
  regionZone: string;
  division: string;
}

function stampOf(user: SeededUser): WriteStamp {
  return { tenantId: user.tenantId, actorId: user.id, at: NOW, version: 1 };
}

function authOf(user: SeededUser, unitId: string): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: { level: 'unit', unitId } };
}

function corporate(tenant: SeededTenant): VerifiedAuthContext {
  const user = tenant.users.corporate;
  return { tenantId: user.tenantId, userId: user.id, assignment: { level: 'corporate' } };
}

function inTenant<T>(tenant: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withTenantTransaction(
    database.app,
    { tenantId: tenant.id, userId: tenant.users.corporate.id, branchIds: [], companyIds: [] },
    run,
  );
}

async function build(): Promise<Network> {
  const tenant = database.fixture.tenants[0];
  const companyA = tenant?.companies[0];
  const companyB = tenant?.companies[1];
  const seeded = tenant?.branches.find((item) => item.companyId === companyA?.id);
  const outside = tenant?.branches.find((item) => item.companyId === companyB?.id);
  if (!tenant || !companyA || !companyB || !seeded || !outside) {
    throw new Error('the fixture needs two companies with a branch each');
  }
  const stamp = stampOf(tenant.users.corporate);
  const ids = {
    division: uuidv7(),
    regionZone: uuidv7(),
    regionOne: uuidv7(),
    regionTwo: uuidv7(),
    zoneOne: uuidv7(),
    zoneTwo: uuidv7(),
    zoneThree: uuidv7(),
    extraOne: uuidv7(),
    extraTwo: uuidv7(),
    extraThree: uuidv7(),
  };
  await inTenant(tenant, async (tx) => {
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
    await ensureCompanyUnit(tx, companyA.id, stamp);
    await ensureCompanyUnit(tx, companyB.id, stamp);
    await unit(ids.division, 'division', { id: companyA.id, level: 'company' });
    await unit(ids.regionZone, 'region_zone', { id: ids.division, level: 'division' });
    const zoneParent = { id: ids.regionZone, level: 'region_zone' as const };
    await unit(ids.regionOne, 'region', zoneParent);
    await unit(ids.regionTwo, 'region', zoneParent);
    await unit(ids.zoneOne, 'zone', { id: ids.regionOne, level: 'region' });
    await unit(ids.zoneTwo, 'zone', { id: ids.regionOne, level: 'region' });
    await unit(ids.zoneThree, 'zone', { id: ids.regionTwo, level: 'region' });
    for (const [id, code] of [
      [ids.extraOne, 'x1'],
      [ids.extraTwo, 'x2'],
      [ids.extraThree, 'x3'],
    ] as const) {
      await insertBranch(tx, { id, companyId: companyA.id, code, name: code, stamp });
    }
    const place = (branchId: string, zoneId: string) =>
      placeBranch(tx, branchId, stamp, { zoneId, activeFrom: START });
    await place(seeded.id, ids.zoneOne);
    await place(ids.extraOne, ids.zoneTwo);
    await place(ids.extraTwo, ids.zoneThree);
    await place(ids.extraThree, ids.zoneThree);
    await placeBranch(tx, outside.id, stamp, { activeFrom: START });
  });
  return {
    tenant,
    companyA: companyA.id,
    companyB: companyB.id,
    inFirstRegion: [seeded.id, ids.extraOne],
    inSecondRegion: [ids.extraTwo, ids.extraThree],
    outsideCompany: outside.id,
    regionOne: ids.regionOne,
    regionTwo: ids.regionTwo,
    zoneOne: ids.zoneOne,
    zoneThree: ids.zoneThree,
    regionZone: ids.regionZone,
    division: ids.division,
  };
}

function asRegional<T>(
  net: Network,
  unitId: string,
  resolver: ScopeResolver,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return withScopedTransaction(
    database.app,
    authOf(net.tenant.users.corporate, unitId),
    resolver,
    run,
  );
}

function setTimeZones(tenant: SeededTenant, branchIds: readonly string[], timeZone: string) {
  return inTenant(tenant, (tx) =>
    tx
      .update(branchTable)
      .set({ timeZone })
      .where(inArray(branchTable.id, [...branchIds])),
  );
}

function sorted(ids: readonly string[]): string[] {
  return [...ids].sort();
}

describe('regional scope (ADR-0017 spike items 3 and 4)', () => {
  let net: Network;
  const present = () => orgScopeResolver(database.app, { now: () => NOW });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    net = await build();
    const admin = net.tenant.users.corporate;
    const everyBranch = [...net.inFirstRegion, ...net.inSecondRegion, net.outsideCompany];
    await withScopedTransaction(database.app, corporate(net.tenant), present(), async (tx) => {
      for (const branchId of everyBranch) {
        await insertBranchSetting(tx, {
          id: uuidv7(),
          branchId,
          code: `b-${branchId.slice(-6)}`,
          name: 'Branch setting',
          stamp: stampOf(admin),
        });
      }
      for (const companyId of [net.companyA, net.companyB]) {
        await insertCompanySetting(tx, {
          id: uuidv7(),
          companyId,
          code: `c-${companyId.slice(-6)}`,
          name: 'Company setting',
          stamp: stampOf(admin),
        });
      }
    });
  });

  it('item 4: a region reads the rows of every branch under it and none outside it', async () => {
    const admin = net.tenant.users.corporate;
    expect(await present().resolve(authOf(admin, net.regionOne))).toEqual({
      branchIds: sorted(net.inFirstRegion),
      companyIds: [net.companyA],
    });
    const first = await asRegional(net, net.regionOne, present(), (tx) =>
      tx.select({ branchId: branchSetting.branchId }).from(branchSetting),
    );
    expect(sorted(first.map((row) => row.branchId))).toEqual(sorted(net.inFirstRegion));
    const second = await asRegional(net, net.regionTwo, present(), (tx) =>
      tx.select({ branchId: branchSetting.branchId }).from(branchSetting),
    );
    expect(sorted(second.map((row) => row.branchId))).toEqual(sorted(net.inSecondRegion));
  });

  it('item 4: company-owned rows follow the companies of the branches, never another company', async () => {
    const rows = await asRegional(net, net.regionOne, present(), (tx) =>
      tx.select({ companyId: companySetting.companyId }).from(companySetting),
    );
    expect(rows.map((row) => row.companyId)).toEqual([net.companyA]);
  });

  it('item 4: a regional user cannot change or add a row outside the region', async () => {
    const admin = net.tenant.users.corporate;
    const outsideBranch = net.inSecondRegion[0] ?? '';
    const ownBranch = net.inFirstRegion[0] ?? '';
    const changed = await asRegional(net, net.regionOne, present(), (tx) =>
      tx
        .update(branchSetting)
        .set({ name: 'Hijacked' })
        .where(eq(branchSetting.branchId, outsideBranch))
        .returning({ id: branchSetting.id }),
    );
    expect(changed).toEqual([]);
    await expect(
      asRegional(net, net.regionOne, present(), (tx) =>
        insertBranchSetting(tx, {
          id: uuidv7(),
          branchId: outsideBranch,
          code: 'intruder',
          name: 'Intruder',
          stamp: stampOf(admin),
        }),
      ),
    ).rejects.toThrow();
    const own = await asRegional(net, net.regionOne, present(), (tx) =>
      insertBranchSetting(tx, {
        id: uuidv7(),
        branchId: ownBranch,
        code: 'mine',
        name: 'Mine',
        stamp: stampOf(admin),
      }),
    );
    expect(own.ownerId).toBe(ownBranch);
  });

  it('item 4: a division reaches every branch under it, in its one company', async () => {
    const resolved = await present().resolve(authOf(net.tenant.users.corporate, net.division));
    expect(resolved).toEqual({
      branchIds: sorted([...net.inFirstRegion, ...net.inSecondRegion]),
      companyIds: [net.companyA],
    });
  });

  it('item 4: another tenant gets nothing from this tenant unit', async () => {
    const other = database.fixture.tenants[1];
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }
    const resolved = await present().resolve({
      tenantId: other.id,
      userId: other.users.corporate.id,
      assignment: { level: 'unit', unitId: net.regionOne },
    });
    expect(resolved).toEqual({ branchIds: [], companyIds: [] });
  });

  it('gives a region with no branch today an empty scope that passes the scope check and reads no row', async () => {
    const admin = net.tenant.users.corporate;
    const empty = uuidv7();
    await inTenant(net.tenant, async (tx) => {
      await insertUnit(tx, {
        id: empty,
        level: 'region',
        code: 'empty',
        name: 'New region',
        hidden: false,
        activeFrom: START,
        stamp: stampOf(admin),
      });
      await insertLink(tx, {
        id: uuidv7(),
        childId: empty,
        childLevel: 'region',
        parentId: net.regionZone,
        parentLevel: 'region_zone',
        validFrom: START,
        stamp: stampOf(admin),
      });
    });
    const auth = authOf(admin, empty);
    const scope = await present().resolve(auth);
    expect(scope).toEqual({ branchIds: [], companyIds: [] });
    expect(() => assertAssignmentInScope(auth, scope)).not.toThrow();
    const rows = await asRegional(net, empty, present(), async (tx) => [
      ...(await tx.select({ id: branchSetting.id }).from(branchSetting)),
      ...(await tx.select({ id: companySetting.id }).from(companySetting)),
    ]);
    expect(rows).toEqual([]);
  });

  it('item 3: a move shows on the first request on or after its effective date, with no cache', async () => {
    const admin = net.tenant.users.corporate;
    const mover = net.inSecondRegion[0] ?? '';
    // The branch moves from region two to region one (zone one) on 1 Dec 2026.
    await inTenant(net.tenant, (tx) =>
      replacePlacement(
        tx,
        { id: mover, level: 'branch' },
        { id: net.zoneOne, level: 'zone' },
        '2026-12-01',
        stampOf(admin),
      ),
    );
    let clock = new Date('2026-11-30T12:00:00Z');
    const scope = orgScopeResolver(database.app, { now: () => clock });
    const one = authOf(admin, net.regionOne);
    const two = authOf(admin, net.regionTwo);
    expect((await scope.resolve(one)).branchIds).not.toContain(mover);
    expect((await scope.resolve(two)).branchIds).toContain(mover);
    clock = new Date('2026-12-01T00:30:00Z');
    expect((await scope.resolve(one)).branchIds).toContain(mover);
    expect((await scope.resolve(two)).branchIds).not.toContain(mover);
    // The same resolver, asked about a day before the move, forgets nothing it should not.
    clock = new Date('2026-11-30T12:00:00Z');
    expect((await scope.resolve(one)).branchIds).not.toContain(mover);
  });

  it('judges each branch on its own business date, so a branch is in one region at any moment', async () => {
    const admin = net.tenant.users.corporate;
    const [newYork, mover] = net.inFirstRegion;
    if (!newYork || !mover) {
      throw new Error('region one needs two branches');
    }
    // Region one keeps a branch in New York. The mover and all of region two are in Kolkata.
    await setTimeZones(net.tenant, [newYork], 'America/New_York');
    await setTimeZones(net.tenant, [mover, ...net.inSecondRegion], 'Asia/Kolkata');
    // The mover leaves region one for region two on 1 Dec 2026 at its branch.
    await inTenant(net.tenant, (tx) =>
      replacePlacement(
        tx,
        { id: mover, level: 'branch' },
        { id: net.zoneThree, level: 'zone' },
        '2026-12-01',
        stampOf(admin),
      ),
    );
    const one = authOf(admin, net.regionOne);
    const two = authOf(admin, net.regionTwo);
    // 23:30 on 30 Nov in Kolkata: still in region one only.
    let clock = new Date('2026-11-30T18:00:00Z');
    const scope = orgScopeResolver(database.app, { now: () => clock });
    expect((await scope.resolve(one)).branchIds).toEqual(sorted([newYork, mover]));
    expect((await scope.resolve(two)).branchIds).toEqual(sorted(net.inSecondRegion));
    // 00:30 on 1 Dec in Kolkata, still 30 Nov in New York: in region two only.
    clock = new Date('2026-11-30T19:00:00Z');
    expect((await scope.resolve(one)).branchIds).toEqual([newYork]);
    expect((await scope.resolve(two)).branchIds).toEqual(sorted([mover, ...net.inSecondRegion]));
  });

  it("never gives a region another company's branch or rows while a move crosses midnight", async () => {
    const admin = net.tenant.users.corporate;
    const [newYork, mover] = net.inFirstRegion;
    if (!newYork || !mover) {
      throw new Error('region one needs two branches');
    }
    await setTimeZones(net.tenant, [newYork], 'America/New_York');
    await setTimeZones(net.tenant, [mover], 'Asia/Kolkata');
    // moveBranchToCompany at 00:30 on 1 Dec in Kolkata (still 30 Nov in New York): the branch
    // changes company and leaves the region from 1 Dec at the branch.
    const at = new Date('2026-11-30T19:00:00Z');
    await inTenant(net.tenant, async (tx) => {
      await tx
        .update(branchTable)
        .set({ companyId: net.companyB })
        .where(eq(branchTable.id, mover));
      await relinkBranchToCompany(tx, mover, net.companyB, { ...stampOf(admin), at });
    });
    const scope = orgScopeResolver(database.app, { now: () => at });
    expect(await scope.resolve(authOf(admin, net.regionOne))).toEqual({
      branchIds: [newYork],
      companyIds: [net.companyA],
    });
    const rows = await asRegional(net, net.regionOne, scope, (tx) =>
      tx.select({ companyId: companySetting.companyId }).from(companySetting),
    );
    expect(rows.map((row) => row.companyId)).toEqual([net.companyA]);
  });

  it('refuses a regional user the company list, detail and where-used, and lists only its branches', async () => {
    const admin = net.tenant.users.corporate;
    const code = net.tenant.companies[0]?.code ?? '';
    const regional = { db: database.app, auth: authOf(admin, net.regionOne), resolver: present() };
    await expect(listCompanies(regional, {})).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(readCompanyByCode(regional, code)).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(readCompanyWhereUsed(regional, code)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    // A company asked for in the query is ignored: the list is the region's branches.
    const listed = await listBranches(regional, { companyId: net.companyB });
    expect(sorted(listed.rows.map((row) => row.id))).toEqual(sorted(net.inFirstRegion));
  });

  it('a branch inactive today drops out of the region, and stays in it on earlier days', async () => {
    const admin = net.tenant.users.corporate;
    const retired = net.inFirstRegion[1] ?? '';
    await inTenant(net.tenant, (tx) =>
      setUnitInactiveFrom(tx, { id: retired, version: 1 }, '2026-06-01', stampOf(admin)),
    );
    const resolved = await present().resolve(authOf(admin, net.regionOne));
    expect(resolved.branchIds).toEqual([net.inFirstRegion[0]]);
    const earlier = orgScopeResolver(database.app, {
      now: () => new Date('2026-05-31T12:00:00Z'),
    });
    expect((await earlier.resolve(authOf(admin, net.regionOne))).branchIds).toHaveLength(2);
  });

  it('offers only active, visible divisions, region zones, regions and zones to an assignment', async () => {
    const admin = net.tenant.users.corporate;
    const hidden = uuidv7();
    const allowed = await inTenant(net.tenant, async (tx) => {
      await insertUnit(tx, {
        id: hidden,
        level: 'division',
        code: null,
        name: null,
        hidden: true,
        defaultFor: net.companyA,
        activeFrom: START,
        stamp: stampOf(admin),
      });
      return assignableScopeUnits(
        tx,
        [
          net.division,
          net.regionOne,
          net.zoneOne,
          net.companyA,
          net.outsideCompany,
          hidden,
          uuidv7(),
        ],
        NOW,
      );
    });
    expect(sorted([...allowed])).toEqual(sorted([net.division, net.regionOne, net.zoneOne]));
  });
});
