import { performance } from 'node:perf_hooks';
import { eq } from 'drizzle-orm';
import { withTenantTransaction } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { orgScopeResolver } from '../../application/scope-resolver';
import { branchesUnderAsOfTx, unitPathAsOfTx } from '../../application/unit-tree';
import { branch } from '../../infra/schema';
import {
  explainAsOfReads,
  measureSingleStatements,
  FIRST_YEAR,
  LEVEL_COUNTS,
  seedLargeHierarchy,
  YEARS_OF_MOVES,
  type BenchmarkNetwork,
} from './hierarchy-benchmark.sql-escape';

/**
 * ADR-0017 spike item 2: the as-of path of one branch, and the branch set of one region,
 * at 5,000 units and 20 years of yearly moves, each under 5 ms at the 95th percentile.
 * It seeds about 100,000 links, so it runs only with `HIERARCHY_BENCHMARK=1`. It prints the numbers and
 * the query plans, and asserts the budget (`HIERARCHY_P95_BUDGET_MS`, default 5).
 */

const database = useTestDatabase();
const BUDGET_MS = Number(process.env.HIERARCHY_P95_BUDGET_MS ?? '5');
const WARM_UP = 50;
const RUNS = 300;

let state: BenchmarkNetwork;

function random(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return value / 4_294_967_296;
  };
}

function pick<T>(items: readonly T[], next: () => number): T {
  const found = items[Math.floor(next() * items.length)];
  if (found === undefined) {
    throw new Error('nothing to pick from');
  }
  return found;
}

function randomDate(next: () => number): string {
  const day = new Date(Date.UTC(FIRST_YEAR, 0, 1) + Math.floor(next() * 365 * 20.9) * 86_400_000);
  return day.toISOString().slice(0, 10);
}

function percentile(values: number[], p: number): number {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * p) - 1)] ?? 0;
}

function summary(name: string, values: number[]): string {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return `${name}: p50 ${percentile(values, 0.5).toFixed(2)} ms, p95 ${percentile(values, 0.95).toFixed(2)} ms, p99 ${percentile(values, 0.99).toFixed(2)} ms, mean ${mean.toFixed(2)} ms, n ${values.length}`;
}

describe.skipIf(process.env.HIERARCHY_BENCHMARK !== '1')(
  'ADR-0017 spike item 2: as-of reads at volume',
  () => {
    beforeAll(async () => {
      await database.reset();
      const tenant = database.fixture.tenants[0];
      if (!tenant) {
        throw new Error('the fixture needs a tenant');
      }
      state = await seedLargeHierarchy(database.adminUrl, tenant.id, tenant.users.corporate.id);
    }, 300_000);

    it('reads one branch path and one region set under the budget at the 95th percentile', async () => {
      const tenant = database.fixture.tenants[0];
      if (!tenant) {
        throw new Error('the fixture needs a tenant');
      }
      const next = random(42);
      const context = {
        tenantId: tenant.id,
        userId: tenant.users.corporate.id,
        branchIds: [],
        companyIds: [],
      };
      const units = Object.values(LEVEL_COUNTS).reduce((sum, count) => sum + count, 0);
      expect(units).toBe(5000);
      expect(YEARS_OF_MOVES).toBe(20);

      const pathTimes: number[] = [];
      const setTimes: number[] = [];
      let setSizes = 0;
      await withTenantTransaction(database.app, context, async (tx) => {
        for (let index = 0; index < WARM_UP; index += 1) {
          await unitPathAsOfTx(tx, pick(state.branchIds, next), randomDate(next));
          await branchesUnderAsOfTx(tx, pick(state.regionIds, next), randomDate(next));
        }
        for (let index = 0; index < RUNS; index += 1) {
          const branchId = pick(state.branchIds, next);
          const date = randomDate(next);
          const startPath = performance.now();
          const path = await unitPathAsOfTx(tx, branchId, date);
          pathTimes.push(performance.now() - startPath);
          expect(path.length).toBe(6);
          expect(path[path.length - 1]?.level).toBe('company');
        }
        for (let index = 0; index < RUNS; index += 1) {
          const regionId = pick(state.regionIds, next);
          const date = randomDate(next);
          const startSet = performance.now();
          const set = await branchesUnderAsOfTx(tx, regionId, date);
          setTimes.push(performance.now() - startSet);
          setSizes += set.length;
        }
      });

      const resolver = orgScopeResolver(database.app, {
        now: () => new Date('2026-11-22T12:00:00Z'),
      });
      const resolveTimes: number[] = [];
      for (let index = 0; index < 100; index += 1) {
        const startResolve = performance.now();
        await resolver.resolve({
          tenantId: context.tenantId,
          userId: context.userId,
          assignment: { level: 'unit', unitId: pick(state.regionIds, next) },
        });
        resolveTimes.push(performance.now() - startResolve);
      }

      // The same at an instant when ten branches (in Kolkata) are a day ahead of the rest (UTC), so
      // every resolve reads the region's branch set once per date. The zone check reads
      // pg_timezone_names, which is slow, so the rows are updated one per statement.
      for (const branchId of state.branchIds.filter((_id, index) => index % 450 === 0)) {
        await withTenantTransaction(database.app, context, (tx) =>
          tx.update(branch).set({ timeZone: 'Asia/Kolkata' }).where(eq(branch.id, branchId)),
        );
      }
      const twoDates = orgScopeResolver(database.app, {
        now: () => new Date('2026-11-22T20:00:00Z'),
      });
      const twoDateTimes: number[] = [];
      for (let index = 0; index < 100; index += 1) {
        const startResolve = performance.now();
        await twoDates.resolve({
          tenantId: context.tenantId,
          userId: context.userId,
          assignment: { level: 'unit', unitId: pick(state.regionIds, next) },
        });
        twoDateTimes.push(performance.now() - startResolve);
      }

      const plans = await explainAsOfReads(database.appUrl, tenant.id, {
        childId: pick(state.branchIds, next),
        parentId: pick(state.regionIds, next),
        date: '2016-06-15',
      });
      const single = await measureSingleStatements(database.appUrl, tenant.id, {
        branchIds: state.branchIds,
        regionIds: state.regionIds,
        dates: Array.from({ length: RUNS }, () => randomDate(next)),
      });
      console.info(
        [
          `units ${units}, links ${units * YEARS_OF_MOVES - YEARS_OF_MOVES}`,
          summary('as-of path of one branch (unitPathAsOfTx)', pathTimes),
          summary('branch set of one region (branchesUnderAsOfTx)', setTimes),
          `mean branches per region set: ${(setSizes / RUNS).toFixed(1)}`,
          summary('full RO resolve (orgScopeResolver, own transaction)', resolveTimes),
          summary('full RO resolve, branches on two dates (two time zones)', twoDateTimes),
          summary('reference: select 1', single.ping),
          summary('reference: the path as one recursive statement', single.path),
          summary('reference: the region set as one recursive statement', single.set),
          'plan, link of one child on a date:',
          ...plans.path,
          'plan, children of one parent on a date:',
          ...plans.set,
        ].join('\n'),
      );
      expect(percentile(pathTimes, 0.95)).toBeLessThan(BUDGET_MS);
      expect(percentile(setTimes, 0.95)).toBeLessThan(BUDGET_MS);
    }, 300_000);
  },
);
