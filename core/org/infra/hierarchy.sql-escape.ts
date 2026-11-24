import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { UnitLevel } from '@loomtiq/contracts';

/**
 * The as-of path of a unit and the branch set under a unit, each as one recursive statement.
 *
 * Why raw SQL: the Drizzle builder cannot express a recursive query, and the same answers read one
 * statement per step cost 28.4 ms (path) and 8.1 ms (set) at the 95th percentile at 5,000 units,
 * because each statement is planned again under row-level security (ADR-0017 spike item 2). As one
 * statement each, both take 2.2 ms at the 50th and 4.4 ms at the 95th percentile (PostgreSQL 18; the
 * stack targets 16). Office of the CTO approved this file on 22 Nov 2026.
 *
 * The regional resolver (`application/scope-resolver.ts`) judges each branch on its own business
 * date. It calls `selectBranchesUnder` once per date in use across the tenant, so this file gained no
 * new statement for that change.
 *
 * Every value is a bound parameter (the id list is one array parameter built from ids this module just read). The statements run on the caller's scoped transaction, so the
 * tenant policy on `org.unit`, `org.unit_link`, `org.company` and `org.branch` still applies.
 * A link applies on a date when `valid_from <= date` and `valid_to` is null or after the date,
 * the same half-open range `appliesOn` uses in `unit-repository.ts`.
 */

export interface PathRow {
  id: string;
  level: UnitLevel;
  hidden: boolean;
  code: string | null;
  name: string | null;
}

/** The unit, then its parent on `asOf`, up to the root. At most `maxDepth` steps. Root last. */
export async function selectUnitPath(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
  maxDepth: number,
): Promise<PathRow[]> {
  const result = await tx.execute(sql`
    with recursive walk as (
      select u.id, u.level, u.hidden, u.code, u.name, 1 as depth
      from org.unit u
      where u.id = ${unitId}::uuid
      union all
      select p.id, p.level, p.hidden, p.code, p.name, walk.depth + 1
      from walk
      join org.unit_link l
        on l.child_id = walk.id
       and l.valid_from <= ${asOf}::date
       and (l.valid_to is null or l.valid_to > ${asOf}::date)
      join org.unit p on p.id = l.parent_id
      where walk.depth < ${maxDepth}::int
    )
    select id, level, hidden, code, name from walk order by depth
  `);
  const rows = result.rows as unknown as PathRow[];
  // A company or branch keeps its code and name on its own row. They are read in a second statement,
  // because joining those two tables here makes the plan cost more than the walk itself.
  const owned = rows.filter((row) => row.level === 'company' || row.level === 'branch');
  if (owned.length === 0) {
    return rows;
  }
  const ids = `{${owned.map((row) => row.id).join(',')}}`;
  const names = await tx.execute(sql`
    select id, code, name from org.company where id = any(${ids}::uuid[])
    union all
    select id, code, name from org.branch where id = any(${ids}::uuid[])
  `);
  const byId = new Map(
    (names.rows as unknown as { id: string; code: string; name: string }[]).map((row) => [
      row.id,
      row,
    ]),
  );
  return rows.map((row) => ({
    ...row,
    code: row.code ?? byId.get(row.id)?.code ?? null,
    name: row.name ?? byId.get(row.id)?.name ?? null,
  }));
}

/** Ids of the branch-level units at or under `unitId` on `asOf`, at most `maxDepth` levels down. */
export async function selectBranchesUnder(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
  maxDepth: number,
): Promise<string[]> {
  const result = await tx.execute(sql`
    with recursive down as (
      select u.id, u.level, 0 as depth from org.unit u where u.id = ${unitId}::uuid
      union all
      select c.id, c.level, down.depth + 1
      from down
      join org.unit_link l
        on l.parent_id = down.id
       and l.valid_from <= ${asOf}::date
       and (l.valid_to is null or l.valid_to > ${asOf}::date)
      join org.unit c on c.id = l.child_id
      where down.level <> 'branch' and down.depth < ${maxDepth}::int
    )
    select id from down where level = 'branch'
  `);
  return (result.rows as unknown as { id: string }[]).map((row) => row.id);
}
