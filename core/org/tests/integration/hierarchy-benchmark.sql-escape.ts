import { performance } from 'node:perf_hooks';
import { Pool } from 'pg';
import { ignoreAdminShutdown } from '@loomtiq/db';

/**
 * Volume seed for the ADR-0017 item 2 benchmark. It writes straight to the org tables as the
 * migration owner (row-level security does not apply to it), set-based, so 5,000 units and about
 * 100,000 dated links go in within seconds. It is test support only.
 */

/** Units per level. The sum is 5,000: one company, 4,474 branches, and the rest above them. */
export const LEVEL_COUNTS = {
  company: 1,
  division: 5,
  region_zone: 20,
  region: 100,
  zone: 400,
  branch: 4474,
} as const;

export const YEARS_OF_MOVES = 20;
export const FIRST_YEAR = 2006;

export interface BenchmarkNetwork {
  regionIds: string[];
  branchIds: string[];
  companyId: string;
}

export async function seedLargeHierarchy(
  adminUrl: string,
  tenantId: string,
  actorId: string,
): Promise<BenchmarkNetwork> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(
      `create temp table bench_unit (id uuid primary key, level text not null, rn int not null) on commit drop`,
    );
    await client.query(
      `create temp table bench_level (level text primary key, parent_level text, cnt int not null) on commit drop`,
    );
    await client.query(
      `insert into bench_level (level, parent_level, cnt) values
        ('company', null, $1), ('division', 'company', $2), ('region_zone', 'division', $3),
        ('region', 'region_zone', $4), ('zone', 'region', $5), ('branch', 'zone', $6)`,
      [
        LEVEL_COUNTS.company,
        LEVEL_COUNTS.division,
        LEVEL_COUNTS.region_zone,
        LEVEL_COUNTS.region,
        LEVEL_COUNTS.zone,
        LEVEL_COUNTS.branch,
      ],
    );
    await client.query(
      `insert into bench_unit (id, level, rn)
       select gen_random_uuid(), l.level, g from bench_level l cross join lateral generate_series(1, l.cnt) g`,
    );
    await client.query(
      `insert into org.company (id, tenant_id, created_by, updated_by, code, name)
       select id, $1, $2, $2, 'bench-co', 'Benchmark company' from bench_unit where level = 'company'`,
      [tenantId, actorId],
    );
    await client.query(
      `insert into org.branch (id, tenant_id, created_by, updated_by, company_id, code, name)
       select b.id, $1, $2, $2, (select id from bench_unit where level = 'company'), 'bb-' || b.rn, 'Branch ' || b.rn
       from bench_unit b where b.level = 'branch'`,
      [tenantId, actorId],
    );
    await client.query(
      `insert into org.unit (id, tenant_id, created_by, updated_by, level, code, name, hidden, active_from)
       select id, $1, $2, $2, level,
         case when level in ('company', 'branch') then null else level || '-' || rn end,
         case when level in ('company', 'branch') then null else level || ' ' || rn end,
         false, make_date($3, 1, 1)
       from bench_unit`,
      [tenantId, actorId, FIRST_YEAR],
    );
    // One placement per child per year, adjacent half-open ranges, the last one open-ended.
    // The parent for each year is a stable pseudo-random pick, so every child moves every year.
    await client.query(
      `insert into org.unit_link
         (id, tenant_id, created_by, updated_by, child_id, child_level, parent_id, parent_level, valid_from, valid_to)
       select gen_random_uuid(), $1, $2, $2, c.id, c.level, p.id, p.level,
         make_date($3::int + y, 1, 1),
         case when y = $4::int - 1 then null else make_date($3::int + y + 1, 1, 1) end
       from bench_unit c
       join bench_level cl on cl.level = c.level and cl.parent_level is not null
       cross join generate_series(0, $4::int - 1) y
       join bench_level pl on pl.level = cl.parent_level
       join bench_unit p on p.level = pl.level and p.rn = 1 + (abs(hashtext(c.id::text || y)) % pl.cnt)`,
      [tenantId, actorId, FIRST_YEAR, YEARS_OF_MOVES],
    );
    const regions = await client.query<{ id: string }>(
      `select id from bench_unit where level = 'region' order by rn`,
    );
    const branches = await client.query<{ id: string }>(
      `select id from bench_unit where level = 'branch' order by rn`,
    );
    const company = await client.query<{ id: string }>(
      `select id from bench_unit where level = 'company'`,
    );
    await client.query('commit');
    await client.query('analyze org.unit');
    await client.query('analyze org.unit_link');
    return {
      regionIds: regions.rows.map((row) => row.id),
      branchIds: branches.rows.map((row) => row.id),
      companyId: company.rows[0]?.id ?? '',
    };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

/**
 * EXPLAIN (ANALYZE, BUFFERS) of the two reads the as-of functions make, run as the app role with the
 * tenant set, so the row-level-security predicate is part of the plan.
 */
export async function explainAsOfReads(
  appUrl: string,
  tenantId: string,
  sample: { childId: string; parentId: string; date: string },
): Promise<{ path: string[]; set: string[] }> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: appUrl, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
    const lines = async (statement: string, values: string[]) =>
      (await client.query<{ 'QUERY PLAN': string }>(statement, values)).rows.map(
        (row) => row['QUERY PLAN'],
      );
    const path = await lines(
      `explain (analyze, buffers) select * from org.unit_link
       where child_id = $1 and valid_from <= $2 and (valid_to is null or valid_to > $2) limit 1`,
      [sample.childId, sample.date],
    );
    const set = await lines(
      `explain (analyze, buffers) select * from org.unit_link
       where parent_id = any (array[$1]::uuid[]) and valid_from <= $2 and (valid_to is null or valid_to > $2)`,
      [sample.parentId, sample.date],
    );
    await client.query('rollback');
    return { path, set };
  } finally {
    client.release();
    await pool.end();
  }
}

export interface RoundTripFigures {
  /** Milliseconds for `select 1`: the floor every extra statement pays on this machine. */
  readonly ping: number[];
  /** The as-of path of a branch as one recursive statement. */
  readonly path: number[];
  /** The branch set of a region as one recursive statement. */
  readonly set: number[];
}

/**
 * Evidence for where the time goes: the same two answers as one statement each, against a bare
 * round trip, as the app role with the tenant set. Not used by the application.
 */
export async function measureSingleStatements(
  appUrl: string,
  tenantId: string,
  samples: { branchIds: string[]; regionIds: string[]; dates: string[] },
): Promise<RoundTripFigures> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: appUrl, max: 1 }));
  const client = await pool.connect();
  const ping: number[] = [];
  const path: number[] = [];
  const set: number[] = [];
  const applies = 'l.valid_from <= $2::date and (l.valid_to is null or l.valid_to > $2::date)';
  const pathSql = `with recursive up as (
      select id, level, 1 as depth from org.unit where id = $1
      union all
      select p.id, p.level, up.depth + 1 from up
        join org.unit_link l on l.child_id = up.id and ${applies}
        join org.unit p on p.id = l.parent_id
    ) select id, level from up order by depth`;
  const setSql = `with recursive down as (
      select id, level from org.unit where id = $1
      union all
      select c.id, c.level from down
        join org.unit_link l on l.parent_id = down.id and ${applies}
        join org.unit c on c.id = l.child_id
    ) select id from down where level = 'branch'`;
  try {
    await client.query('begin');
    await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
    const total = samples.dates.length;
    for (let index = -50; index < total; index += 1) {
      const at = Math.max(index, 0);
      const date = samples.dates[at] ?? '2016-06-15';
      const branchId = samples.branchIds[at % samples.branchIds.length] ?? '';
      const regionId = samples.regionIds[at % samples.regionIds.length] ?? '';
      const start = performance.now();
      await client.query('select 1');
      const afterPing = performance.now();
      await client.query(pathSql, [branchId, date]);
      const afterPath = performance.now();
      await client.query(setSql, [regionId, date]);
      const afterSet = performance.now();
      if (index >= 0) {
        ping.push(afterPing - start);
        path.push(afterPath - afterPing);
        set.push(afterSet - afterPath);
      }
    }
    await client.query('rollback');
    return { ping, path, set };
  } finally {
    client.release();
    await pool.end();
  }
}
