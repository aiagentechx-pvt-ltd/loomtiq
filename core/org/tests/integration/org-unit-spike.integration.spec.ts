import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { createDatabase, createPool, migrate, uuidv7, withTenantTransaction } from '@loomtiq/db';
import type { AppDatabase, ModuleRegistration } from '@loomtiq/db';
import { postgresCode, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import type { UnitLevel } from '@loomtiq/contracts';
import { branchesUnderAsOfTx, unitPathAsOfTx } from '../../application/unit-tree';
import { replacePlacement } from '../../application/unit-sync';
import { branch, branchSetting, company, companySetting, unit, unitLink } from '../../infra/schema';
import { insertLink, insertUnit } from '../../infra/unit-repository';
import {
  createMigratorRole,
  dropMigratorRole,
  dropScratchDatabase,
  forcedTables,
  recreateScratchDatabase,
  runAsOwner,
  runStatements,
  scratchDatabaseUrl,
} from './scratch-database.sql-escape';

/**
 * ADR-0017 spike, checklist items 1, 5 and 6. Items 2 to 4 are measured in the regional-scope work.
 */

const database = useTestDatabase();

const LINEAGE: readonly UnitLevel[] = [
  'company',
  'division',
  'region_zone',
  'region',
  'zone',
  'branch',
];

function tenant(): SeededTenant {
  const first = database.fixture.tenants[0];
  if (!first) {
    throw new Error('the fixture needs a tenant');
  }
  return first;
}

function otherTenant(): SeededTenant {
  const second = database.fixture.tenants[1];
  if (!second) {
    throw new Error('the fixture needs a second tenant');
  }
  return second;
}

function inTenant<T>(owner: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withTenantTransaction(
    database.app,
    { tenantId: owner.id, userId: owner.users.corporate.id, branchIds: [], companyIds: [] },
    run,
  );
}

function stampOf(owner: SeededTenant): WriteStamp {
  return { tenantId: owner.id, actorId: owner.users.corporate.id, at: new Date(), version: 1 };
}

async function unitOf(
  owner: SeededTenant,
  level: UnitLevel,
  activeFrom = '2020-01-01',
): Promise<string> {
  const id = uuidv7();
  await inTenant(owner, (tx) =>
    insertUnit(tx, {
      id,
      level,
      code: null,
      name: null,
      hidden: level !== 'company' && level !== 'branch',
      defaultFor: level !== 'company' && level !== 'branch' ? uuidv7() : null,
      activeFrom,
      stamp: stampOf(owner),
    }),
  );
  return id;
}

async function lineage(owner: SeededTenant): Promise<Record<UnitLevel, string>> {
  const ids = {} as Record<UnitLevel, string>;
  for (const level of LINEAGE) {
    ids[level] = await unitOf(owner, level);
  }
  for (let index = 1; index < LINEAGE.length; index += 1) {
    const childLevel = LINEAGE[index];
    const parentLevel = LINEAGE[index - 1];
    if (!childLevel || !parentLevel) {
      continue;
    }
    await link(
      owner,
      ids[childLevel],
      childLevel,
      ids[parentLevel],
      parentLevel,
      '2020-01-01',
      null,
    );
  }
  return ids;
}

async function link(
  owner: SeededTenant,
  childId: string,
  childLevel: UnitLevel,
  parentId: string,
  parentLevel: UnitLevel,
  validFrom: string,
  validTo: string | null,
): Promise<void> {
  await inTenant(owner, (tx) =>
    insertLink(tx, {
      id: uuidv7(),
      childId,
      childLevel,
      parentId,
      parentLevel,
      validFrom,
      validTo,
      stamp: stampOf(owner),
    }),
  );
}

async function rejection(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
  } catch (error) {
    return postgresCode(error);
  }
  return null;
}

const EXCLUSION_VIOLATION = '23P01';
const CHECK_VIOLATION = '23514';

describe('ADR-0017 spike item 1: one parent per child on any date', () => {
  beforeEach(async () => {
    await database.reset();
  });

  async function pair() {
    const owner = tenant();
    const child = await unitOf(owner, 'branch');
    const first = await unitOf(owner, 'zone');
    const second = await unitOf(owner, 'zone');
    return { owner, child, first, second };
  }

  it('rejects two parents on overlapping dates', async () => {
    const { owner, child, first, second } = await pair();
    await link(owner, child, 'branch', first, 'zone', '2026-01-01', '2026-06-01');
    expect(
      await rejection(() =>
        link(owner, child, 'branch', second, 'zone', '2026-03-01', '2026-09-01'),
      ),
    ).toBe(EXCLUSION_VIOLATION);
    expect(
      await rejection(() =>
        link(owner, child, 'branch', second, 'zone', '2026-05-31', '2026-09-01'),
      ),
    ).toBe(EXCLUSION_VIOLATION);
  });

  it('accepts adjacent ranges: the old parent ends on the day the new one starts', async () => {
    const { owner, child, first, second } = await pair();
    await link(owner, child, 'branch', first, 'zone', '2026-01-01', '2026-06-01');
    await link(owner, child, 'branch', second, 'zone', '2026-06-01', null);
    const before = await inTenant(owner, (tx) => unitPathAsOfTx(tx, child, '2026-05-31'));
    const after = await inTenant(owner, (tx) => unitPathAsOfTx(tx, child, '2026-06-01'));
    expect(before[1]?.id).toBe(first);
    expect(after[1]?.id).toBe(second);
  });

  it('rejects a range that shares even one day with a neighbour', async () => {
    const { owner, child, first, second } = await pair();
    await link(owner, child, 'branch', first, 'zone', '2026-01-01', '2026-06-01');
    expect(
      await rejection(() => link(owner, child, 'branch', second, 'zone', '2026-05-31', null)),
    ).toBe(EXCLUSION_VIOLATION);
  });

  it('rejects any later start against an open-ended range, and allows an earlier disjoint one', async () => {
    const { owner, child, first, second } = await pair();
    await link(owner, child, 'branch', first, 'zone', '2026-01-01', null);
    expect(
      await rejection(() => link(owner, child, 'branch', second, 'zone', '2027-01-01', null)),
    ).toBe(EXCLUSION_VIOLATION);
    expect(
      await rejection(() => link(owner, child, 'branch', second, 'zone', '2026-01-01', null)),
    ).toBe(EXCLUSION_VIOLATION);
    expect(
      await rejection(() =>
        link(owner, child, 'branch', second, 'zone', '2025-01-01', '2026-01-02'),
      ),
    ).toBe(EXCLUSION_VIOLATION);
    await link(owner, child, 'branch', second, 'zone', '2025-01-01', '2026-01-01');
  });

  it('allows the same dates for a different child and for a different tenant', async () => {
    const { owner, child, first } = await pair();
    await link(owner, child, 'branch', first, 'zone', '2026-01-01', null);
    const sibling = await unitOf(owner, 'branch');
    await link(owner, sibling, 'branch', first, 'zone', '2026-01-01', null);
    const stranger = otherTenant();
    const strangerChild = await unitOf(stranger, 'branch');
    const strangerParent = await unitOf(stranger, 'zone');
    await link(stranger, strangerChild, 'branch', strangerParent, 'zone', '2026-01-01', null);
  });

  it('refuses a parent that is not exactly one level above, and a backwards range', async () => {
    const owner = tenant();
    const division = await unitOf(owner, 'division');
    const company = await unitOf(owner, 'company');
    const region = await unitOf(owner, 'region');
    expect(
      await rejection(() => link(owner, region, 'region', company, 'company', '2026-01-01', null)),
    ).toBe(CHECK_VIOLATION);
    expect(
      await rejection(() =>
        link(owner, division, 'division', company, 'company', '2026-01-01', '2025-01-01'),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it("refuses a link whose parent belongs to another tenant's units", async () => {
    const owner = tenant();
    const stranger = otherTenant();
    const child = await unitOf(owner, 'branch');
    const foreign = await unitOf(stranger, 'zone');
    expect(
      await rejection(() => link(owner, child, 'branch', foreign, 'zone', '2026-01-01', null)),
    ).not.toBeNull();
  });
});

describe('ADR-0017 spike item 6: a future-dated move leaves earlier dates alone', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('keeps the as-of path and the branch set the same for dates before the move', async () => {
    const owner = tenant();
    const ids = await lineage(owner);
    const otherZone = await unitOf(owner, 'zone');
    await link(owner, otherZone, 'zone', ids.region, 'region', '2020-01-01', null);

    const dates = ['2020-01-01', '2024-06-15', '2026-12-31'];
    const pathsBefore = await inTenant(owner, async (tx) =>
      Promise.all(dates.map((date) => unitPathAsOfTx(tx, ids.branch, date))),
    );
    const branchesBefore = await inTenant(owner, async (tx) =>
      Promise.all(dates.map((date) => branchesUnderAsOfTx(tx, ids.zone, date))),
    );
    expect(pathsBefore[0]?.map((node) => node.id)).toEqual([
      ids.branch,
      ids.zone,
      ids.region,
      ids.region_zone,
      ids.division,
      ids.company,
    ]);

    await inTenant(owner, (tx) =>
      replacePlacement(
        tx,
        { id: ids.branch, level: 'branch' },
        { id: otherZone, level: 'zone' },
        '2027-04-01',
        stampOf(owner),
      ),
    );

    const pathsAfter = await inTenant(owner, async (tx) =>
      Promise.all(dates.map((date) => unitPathAsOfTx(tx, ids.branch, date))),
    );
    const branchesAfter = await inTenant(owner, async (tx) =>
      Promise.all(dates.map((date) => branchesUnderAsOfTx(tx, ids.zone, date))),
    );
    expect(pathsAfter).toEqual(pathsBefore);
    expect(branchesAfter).toEqual(branchesBefore);

    const onTheDay = await inTenant(owner, (tx) => unitPathAsOfTx(tx, ids.branch, '2027-04-01'));
    expect(onTheDay[1]?.id).toBe(otherZone);
    const dayBefore = await inTenant(owner, (tx) => unitPathAsOfTx(tx, ids.branch, '2027-03-31'));
    expect(dayBefore[1]?.id).toBe(ids.zone);
    expect(await inTenant(owner, (tx) => branchesUnderAsOfTx(tx, otherZone, '2027-04-01'))).toEqual(
      [ids.branch],
    );
    expect(await inTenant(owner, (tx) => branchesUnderAsOfTx(tx, ids.zone, '2027-04-01'))).toEqual(
      [],
    );
  });
});

describe('ADR-0017 spike item 5: existing companies and branches become units', () => {
  const maintenanceUrl =
    process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
  const appCredentials = new URL(
    process.env.DATABASE_URL ?? 'postgresql://loomtiq_app:loomtiq_app@127.0.0.1:5432/loomtiq',
  );
  const scratch = 'loomtiq_org_unit_backfill_scratch';
  const migrationUrl = scratchDatabaseUrl(maintenanceUrl, scratch);
  // The application role on the same server as the migration user.
  const appHost = new URL(migrationUrl);
  appHost.username = appCredentials.username;
  appHost.password = appCredentials.password;
  const appUrl = appHost.toString();

  afterAll(async () => {
    await dropScratchDatabase(maintenanceUrl, scratch);
  });

  it('moves existing rows to units with their ids unchanged, through forward-only migrations', async () => {
    await recreateScratchDatabase(maintenanceUrl, scratch);
    const migrations = resolve(__dirname, '../../infra/migrations');
    const upTo0004 = mkdtempSync(join(tmpdir(), 'loomtiq-org-old-'));
    cpSync(migrations, upTo0004, { recursive: true });
    const journalPath = join(upTo0004, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: { idx: number }[];
    };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 4);
    writeFileSync(journalPath, JSON.stringify(journal));
    const registration = (folder: string): ModuleRegistration => ({
      moduleName: 'org',
      schema: 'org',
      migrationsFolder: folder,
      appendOnlyTables: [],
    });

    await migrate({ migrationUrl, appUrl, modules: [registration(upTo0004)], check: false });

    const pool = createPool(migrationUrl);
    const admin = createDatabase(pool);
    try {
      const tenantId = uuidv7();
      const actor = uuidv7();
      const stamp = { tenantId, createdBy: actor, updatedBy: actor };
      const companyA = uuidv7();
      const companyB = uuidv7();
      const retired = uuidv7();
      const east = uuidv7();
      const west = uuidv7();
      const closed = uuidv7();
      await admin.insert(company).values([
        { id: companyA, code: 'A', name: 'Alpha', ...stamp },
        { id: companyB, code: 'B', name: 'Beta', ...stamp },
        { id: retired, code: 'R', name: 'Retired', active: false, ...stamp },
      ]);
      await admin.insert(branch).values([
        {
          id: east,
          companyId: companyA,
          code: '1001',
          name: 'East',
          address: 'East road',
          ...stamp,
        },
        { id: west, companyId: companyA, code: '1002', name: 'West', ...stamp },
        { id: closed, companyId: companyB, code: '2001', name: 'Closed', active: false, ...stamp },
      ]);
      await admin
        .insert(branchSetting)
        .values({ branchId: east, code: 'calendar', name: 'Calendar', ...stamp });
      await admin
        .insert(companySetting)
        .values({ companyId: companyA, code: 'fy', name: 'Year', ...stamp });

      await migrate({ migrationUrl, appUrl, modules: [registration(migrations)], check: false });

      const units = await admin.select().from(unit);
      const byId = new Map(units.map((row) => [row.id, row]));
      for (const id of [companyA, companyB, retired]) {
        expect(byId.get(id)?.level).toBe('company');
      }
      for (const id of [east, west, closed]) {
        expect(byId.get(id)?.level).toBe('branch');
      }
      expect(byId.get(retired)?.inactiveFrom).not.toBeNull();
      expect(byId.get(closed)?.inactiveFrom).not.toBeNull();
      expect(byId.get(east)?.inactiveFrom).toBeNull();
      // Four hidden levels per company, so three companies add twelve units.
      expect(units.filter((row) => row.hidden)).toHaveLength(12);

      // The masters are untouched, and their references still resolve.
      expect((await admin.select().from(company)).map((row) => row.id).sort()).toEqual(
        [companyA, companyB, retired].sort(),
      );
      const settings = await admin
        .select({ branchId: branchSetting.branchId, code: branch.code })
        .from(branchSetting)
        .innerJoin(branch, sql`${branch.id} = ${branchSetting.branchId}`);
      expect(settings).toEqual([{ branchId: east, code: '1001' }]);
      expect(await admin.select().from(companySetting)).toHaveLength(1);

      // Every branch has a complete path to its own company.
      for (const id of [east, west, closed]) {
        const path = await unitPathAsOfTx(admin, id, '2099-01-01');
        expect(path.map((node) => node.level)).toEqual([
          'branch',
          'zone',
          'region',
          'region_zone',
          'division',
          'company',
        ]);
      }
      expect(await rootsOf(admin, [east, west, closed])).toEqual({
        [east]: companyA,
        [west]: companyA,
        [closed]: companyB,
      });

      // The backfill only adds rows: running its statements again adds nothing.
      const unitsBefore = (await admin.select().from(unit)).length;
      const linksBefore = (await admin.select().from(unitLink)).length;
      expect(linksBefore).toBe(12 + 3);
      const statements = readFileSync(join(migrations, '0006_org_units_backfill.sql'), 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0);
      await runStatements(migrationUrl, statements);
      expect((await admin.select().from(unit)).length).toBe(unitsBefore);
      expect((await admin.select().from(unitLink)).length).toBe(linksBefore);
    } finally {
      await pool.end();
    }
  });
  it('copies under a migrator that is not a superuser, as the owner role the runner sets', async () => {
    const nonSuper = 'loomtiq_org_unit_nonsuper_scratch';
    const role = 'loomtiq_org_unit_nonsuper_migrator';
    const nonSuperUrl = scratchDatabaseUrl(maintenanceUrl, nonSuper);
    const nonSuperApp = new URL(nonSuperUrl);
    nonSuperApp.username = appCredentials.username;
    nonSuperApp.password = appCredentials.password;
    await recreateScratchDatabase(maintenanceUrl, nonSuper);
    try {
      const migrations = resolve(__dirname, '../../infra/migrations');
      const upTo0005 = mkdtempSync(join(tmpdir(), 'loomtiq-org-0005-'));
      cpSync(migrations, upTo0005, { recursive: true });
      const journalPath = join(upTo0005, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
        entries: { idx: number }[];
      };
      journal.entries = journal.entries.filter((entry) => entry.idx <= 5);
      writeFileSync(journalPath, JSON.stringify(journal));
      await migrate({
        migrationUrl: nonSuperUrl,
        appUrl: nonSuperApp.toString(),
        modules: [
          {
            moduleName: 'org',
            schema: 'org',
            migrationsFolder: upTo0005,
            appendOnlyTables: [],
          },
        ],
        check: false,
      });

      const pool = createPool(nonSuperUrl);
      const admin = createDatabase(pool);
      try {
        const tenantId = uuidv7();
        const actor = uuidv7();
        const stamp = { tenantId, createdBy: actor, updatedBy: actor };
        const first = uuidv7();
        const second = uuidv7();
        await admin.insert(company).values([
          { id: first, code: 'A', name: 'Alpha', ...stamp },
          { id: second, code: 'B', name: 'Beta', ...stamp },
        ]);
        await admin.insert(branch).values([
          { id: uuidv7(), companyId: first, code: '1', name: 'One', ...stamp },
          { id: uuidv7(), companyId: second, code: '2', name: 'Two', ...stamp },
        ]);

        await createMigratorRole(maintenanceUrl, role, 'migrator-pass', 'org_owner');
        const asRole = new URL(nonSuperUrl);
        asRole.username = role;
        asRole.password = 'migrator-pass';
        const statements = readFileSync(join(migrations, '0006_org_units_backfill.sql'), 'utf8')
          .split('--> statement-breakpoint')
          .map((statement) => statement.trim())
          .filter((statement) => statement.length > 0);

        // The premise: as the owner with FORCE left on, the copy sees no rows and says nothing.
        await runAsOwner(
          asRole.toString(),
          'org_owner',
          statements.filter((statement) => !/alter table .* (no )?force row level/.test(statement)),
        );
        expect((await admin.select().from(unit)).length).toBe(0);

        // The migration as written lifts FORCE for the copy and puts it back.
        await runAsOwner(asRole.toString(), 'org_owner', statements);
        const units = await admin.select().from(unit);
        // Two companies, two branches and four hidden units for each company.
        expect(units).toHaveLength(2 + 2 + 8);
        expect(units.filter((row) => row.hidden)).toHaveLength(8);
        expect(await admin.select().from(unitLink)).toHaveLength(8 + 2);
        expect(await forcedTables(nonSuperUrl)).toEqual(['branch', 'company', 'unit', 'unit_link']);
      } finally {
        await pool.end();
      }
    } finally {
      await dropScratchDatabase(maintenanceUrl, nonSuper);
      await dropMigratorRole(maintenanceUrl, role).catch(() => undefined);
    }
  });
});

async function rootsOf(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<Record<string, string | undefined>> {
  const roots: Record<string, string | undefined> = {};
  for (const id of ids) {
    const path = await unitPathAsOfTx(tx, id, '2099-01-01');
    roots[id] = path[path.length - 1]?.id;
  }
  return roots;
}
