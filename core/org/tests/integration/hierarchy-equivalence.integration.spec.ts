import { and, eq } from 'drizzle-orm';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import { unitLevels, type UnitLevel } from '@loomtiq/contracts';
import {
  branchesUnderAsOfTx,
  rootCompanyOf,
  unitPathAsOfTx,
  type UnitPathNode,
} from '../../application/unit-tree';
import { ensureCompanyUnit, placeBranch, replacePlacement } from '../../application/unit-sync';
import { insertBranch } from '../../infra/repository';
import { unit } from '../../infra/schema';
import { unitIsUnderCompany, unitPathsAsOf } from '../../infra/unit-path-queries';
import { insertLink, insertUnit, setUnitInactiveFrom } from '../../infra/unit-repository';
import { referenceBranchesUnder, referenceUnitPath } from './reference-tree';

/**
 * The single-statement as-of reads (`infra/hierarchy.sql-escape.ts`) must answer exactly as the
 * one-statement-per-step reference does, for every unit and date, through moves, future-dated moves,
 * emptied links, inactive units and a second tenant (ADR-0017 spike item 2).
 */

const database = useTestDatabase();

const START = '2020-01-01';
const NOW = new Date('2026-11-22T12:00:00Z');
const DATES = [
  '2019-12-31',
  START,
  '2023-02-28',
  '2023-03-01',
  '2025-05-31',
  '2025-06-01',
  '2026-11-22',
  '2030-05-31',
  '2030-06-01',
  '2030-12-31',
  '2031-01-01',
  '2040-01-01',
];

function inTenant<T>(tenant: SeededTenant, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withTenantTransaction(
    database.app,
    { tenantId: tenant.id, userId: tenant.users.corporate.id, branchIds: [], companyIds: [] },
    run,
  );
}

function stampOf(tenant: SeededTenant): WriteStamp {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: NOW, version: 1 };
}

/** One company, a full path of real units, five branches, and a hand-made history of moves. */
async function build(tenant: SeededTenant): Promise<string[]> {
  const company = tenant.companies[0];
  const seeded = tenant.branches.find((item) => item.companyId === company?.id);
  if (!company || !seeded) {
    throw new Error('the fixture needs a company with a branch');
  }
  const stamp = stampOf(tenant);
  const ids = Array.from({ length: 6 }, () => uuidv7());
  const [division, regionZone, regionOne, regionTwo, zoneOne, zoneTwo] = ids as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const extra = Array.from({ length: 4 }, () => uuidv7());
  const [moves, futureMove, emptied, retired] = extra as [string, string, string, string];
  const everything = [company.id, ...ids, ...extra, seeded.id];
  await inTenant(tenant, async (tx) => {
    await ensureCompanyUnit(tx, company.id, stamp);
    const unit = async (id: string, level: UnitLevel, parent: string, parentLevel: UnitLevel) => {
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
        parentId: parent,
        parentLevel,
        validFrom: START,
        stamp,
      });
    };
    await unit(division, 'division', company.id, 'company');
    await unit(regionZone, 'region_zone', division, 'division');
    await unit(regionOne, 'region', regionZone, 'region_zone');
    await unit(regionTwo, 'region', regionZone, 'region_zone');
    await unit(zoneOne, 'zone', regionOne, 'region');
    await unit(zoneTwo, 'zone', regionTwo, 'region');
    for (const [id, code] of [
      [moves, 'm1'],
      [futureMove, 'm2'],
      [emptied, 'm3'],
      [retired, 'm4'],
    ] as const) {
      await insertBranch(tx, { id, companyId: company.id, code, name: code, stamp });
    }
    const place = (branchId: string, zoneId: string) =>
      placeBranch(tx, branchId, stamp, { zoneId, activeFrom: START });
    await place(seeded.id, zoneOne);
    await place(moves, zoneOne);
    await place(futureMove, zoneOne);
    await place(emptied, zoneTwo);
    await place(retired, zoneTwo);

    const zone = (id: string) => ({ id, level: 'zone' as const });
    const branch = (id: string) => ({ id, level: 'branch' as const });
    // Two moves in the past, one after the other.
    await replacePlacement(tx, branch(moves), zone(zoneTwo), '2023-03-01', stamp);
    await replacePlacement(tx, branch(moves), zone(zoneOne), '2025-06-01', stamp);
    // A move dated in the future.
    await replacePlacement(tx, branch(futureMove), zone(zoneTwo), '2030-06-01', stamp);
    // A future move that is replaced before it starts, which leaves an emptied link.
    await replacePlacement(tx, branch(emptied), zone(zoneOne), '2031-01-01', stamp);
    await replacePlacement(tx, branch(emptied), zone(zoneOne), '2030-06-01', stamp);
    // An inactive branch and an inactive zone.
    await setUnitInactiveFrom(tx, { id: retired, version: 1 }, '2026-06-01', stamp);
    await setUnitInactiveFrom(tx, { id: zoneTwo, version: 1 }, '2027-01-01', stamp);
  });
  return everything;
}

describe('single-statement as-of reads equal the reference', () => {
  it('answers the same for every unit and date, in both tenants', async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    const [first, second] = database.fixture.tenants;
    if (!first || !second) {
      throw new Error('the fixture needs two tenants');
    }
    const firstIds = await build(first);
    const secondIds = await build(second);
    const unknown = uuidv7();
    const everyId = [...firstIds, ...secondIds, unknown];
    let compared = 0;
    let nonEmptyPaths = 0;
    for (const tenant of [first, second]) {
      await inTenant(tenant, async (tx) => {
        for (const id of everyId) {
          for (const date of DATES) {
            const path = await unitPathAsOfTx(tx, id, date);
            expect(path).toEqual(await referenceUnitPath(tx, id, date));
            expect(await branchesUnderAsOfTx(tx, id, date)).toEqual(
              await referenceBranchesUnder(tx, id, date),
            );
            compared += 1;
            nonEmptyPaths += path.length > 0 ? 1 : 0;
          }
        }
      });
    }
    expect(compared).toBe(2 * everyId.length * DATES.length);
    expect(nonEmptyPaths).toBeGreaterThan(0);

    // The other tenant's units answer nothing, in either implementation.
    await inTenant(first, async (tx) => {
      const foreign = secondIds[1] ?? '';
      expect(await unitPathAsOfTx(tx, foreign, '2026-01-01')).toEqual([]);
      expect(await branchesUnderAsOfTx(tx, foreign, '2026-01-01')).toEqual([]);
    });
    // Spot checks on the history, so equality is not between two empty answers.
    await inTenant(first, async (tx) => {
      const region = firstIds[3] ?? '';
      const before = await branchesUnderAsOfTx(tx, region, '2025-05-31');
      const after = await branchesUnderAsOfTx(tx, region, '2025-06-01');
      expect(before.length).toBeGreaterThan(0);
      expect(after).not.toEqual(before);
    });
  }, 120_000);

  it('PICK-06 TC5 the batched reads answer as the reference does, for every date', async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    const [first] = database.fixture.tenants;
    const company = first?.companies[0];
    if (!first || !company) {
      throw new Error('the fixture needs a tenant with a company');
    }
    const everyId = [...(await build(first)), uuidv7()];
    await inTenant(first, async (tx) => {
      const units = await tx.select({ id: unit.id, level: unit.level }).from(unit);
      let compared = 0;
      for (const date of DATES) {
        const references = new Map<string, UnitPathNode[]>();
        for (const id of [...units.map((row) => row.id), ...everyId]) {
          references.set(id, await referenceUnitPath(tx, id, date));
        }
        const paths = await unitPathsAsOf(tx, everyId, date);
        for (const id of everyId) {
          const reference = references.get(id) ?? [];
          expect(paths.get(id) ?? []).toEqual(reference);
          compared += reference.length > 0 ? 1 : 0;
        }
        for (const level of unitLevels) {
          const expected = units
            .filter((row) => row.level === level)
            .filter((row) => rootCompanyOf(references.get(row.id) ?? []) === company.id)
            .map((row) => row.id);
          const found = await tx
            .select({ id: unit.id })
            .from(unit)
            .where(
              and(
                eq(unit.level, level),
                unitIsUnderCompany(tx, { companyId: company.id, level, asOf: date }),
              ),
            );
          expect(found.map((row) => row.id).sort()).toEqual(expected.sort());
        }
      }
      expect(compared).toBeGreaterThan(0);
    });
  }, 120_000);
});
