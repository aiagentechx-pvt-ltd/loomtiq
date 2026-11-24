import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { unitLevels, type UnitLevel } from '@loomtiq/contracts';
import { selectBranchesUnder, selectUnitPath } from '../infra/hierarchy.sql-escape';
import type { OrgCaller } from './records';

/** One step of an as-of path. Hidden default units are included so the path is complete. */
export interface UnitPathNode {
  readonly id: string;
  readonly level: UnitLevel;
  readonly code: string | null;
  readonly name: string | null;
  readonly hidden: boolean;
}

/**
 * The unit, then its parent, up to the root, as they were on `asOf`
 * (a business date, YYYY-MM-DD). The date is the caller's: this function never
 * reads the clock. A move that starts after `asOf` has no effect on the result.
 * Returns an empty list when the unit does not exist. The path stops early when a
 * unit had no parent on that date, for example before its first placement.
 */
export async function unitPathAsOfTx(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
): Promise<UnitPathNode[]> {
  const rows = await selectUnitPath(tx, unitId, asOf, unitLevels.length);
  return rows.map((row) => ({
    id: row.id,
    level: row.level,
    code: row.code,
    name: row.name,
    hidden: row.hidden,
  }));
}

/**
 * Ids of the branches under a unit on `asOf`. A branch returns itself. Branches
 * are units with the branch's own id, so the ids are `org.branch` ids.
 */
export async function branchesUnderAsOfTx(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
): Promise<string[]> {
  return (await selectBranchesUnder(tx, unitId, asOf, unitLevels.length)).sort();
}

/** As-of path for the regional-scope work. Corporate callers only see their tenant's units. */
export async function unitPathAsOf(
  caller: OrgCaller,
  unitId: string,
  asOf: string,
): Promise<UnitPathNode[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    unitPathAsOfTx(tx, unitId, asOf),
  );
}

/** Branch ids under a unit on a date, for the regional-scope work. */
export async function branchesUnderAsOf(
  caller: OrgCaller,
  unitId: string,
  asOf: string,
): Promise<string[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    branchesUnderAsOfTx(tx, unitId, asOf),
  );
}

/** The company at the top of a path, or null when the path does not reach one. */
export function rootCompanyOf(path: readonly UnitPathNode[]): string | null {
  const last = path[path.length - 1];
  return last?.level === 'company' ? last.id : null;
}

/** True when a unit is offered for new work on a date. */
export function isActiveOn(
  unit: { activeFrom: string; inactiveFrom: string | null },
  date: string,
): boolean {
  return unit.activeFrom <= date && (unit.inactiveFrom === null || unit.inactiveFrom > date);
}
