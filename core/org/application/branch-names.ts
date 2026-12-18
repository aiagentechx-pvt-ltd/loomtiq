import { unitLevels } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { requireScopedRow, withScopedTransaction } from '@loomtiq/tenancy';
import { listVisibleBranchesById, type BranchRecord } from '../infra/repository';
import { listLinksAt, listUnitsById, type UnitRecord } from '../infra/unit-repository';
import { branchTimeZone } from './branch-time-zone';
import type { OrgCaller } from './records';
import { plainDateIn } from './unit-sync';

/** What a screen shows for a branch: its names, whether it is active, and its visible division. */
export interface BranchNameRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly division: { readonly id: string; readonly name: string } | null;
}

/** The parent of each placed unit on one business date. */
type ParentOf = ReadonlyMap<string, string>;

interface PlacedBranch {
  readonly row: BranchRecord;
  /** The ids above the branch on its own business date, nearest first. */
  readonly ancestors: readonly string[];
}

/**
 * The code, name, active flag and visible division of many branches in the caller's scope, in the
 * order of `branchIds`, from one scoped transaction. The division is read as `unitPathAsOf` reads
 * it, on each branch's own business date at `now()`. An id the caller cannot see is not found.
 */
export async function readBranchNames(
  caller: OrgCaller,
  branchIds: readonly string[],
  now: () => Date,
): Promise<BranchNameRecord[]> {
  if (branchIds.length === 0) {
    return [];
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const visible = await listVisibleBranchesById(tx, branchIds);
    const rowById = new Map(visible.map((row) => [row.id, row]));
    const rows = branchIds.map((id) => requireScopedRow(rowById.get(id)));
    const at = now();
    const dateOf = (row: BranchRecord): string => plainDateIn(branchTimeZone(row), at);
    const parentsOn = await parentsByDate(tx, [...new Set(rows.map(dateOf))]);
    const placed = rows.map((row): PlacedBranch => {
      const parentOf = parentsOn.get(dateOf(row));
      return { row, ancestors: parentOf ? ancestorsOf(row.id, parentOf) : [] };
    });
    const ancestorIds = new Set(placed.flatMap((branch) => branch.ancestors));
    const units = new Map(
      (await listUnitsById(tx, [...ancestorIds])).map((item) => [item.id, item]),
    );
    return placed.map((branch) => toBranchName(branch, units));
  });
}

async function parentsByDate(
  tx: AppDatabase,
  dates: readonly string[],
): Promise<Map<string, ParentOf>> {
  const parentsOn = new Map<string, ParentOf>();
  for (const date of dates) {
    const links = await listLinksAt(tx, date);
    parentsOn.set(date, new Map(links.map((link) => [link.childId, link.parentId])));
  }
  return parentsOn;
}

/** The ids above a unit, nearest first, as far as the path goes: the same depth as `unitPathAsOf`. */
function ancestorsOf(unitId: string, parentOf: ParentOf): string[] {
  const ancestors: string[] = [];
  let current = parentOf.get(unitId);
  while (current !== undefined && ancestors.length < unitLevels.length - 1) {
    ancestors.push(current);
    current = parentOf.get(current);
  }
  return ancestors;
}

function toBranchName(
  { row, ancestors }: PlacedBranch,
  units: ReadonlyMap<string, UnitRecord>,
): BranchNameRecord {
  const division = ancestors
    .map((id) => units.get(id))
    .find((item) => item?.level === 'division' && !item.hidden);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    active: row.active,
    division: division?.code && division.name ? { id: division.id, name: division.name } : null,
  };
}
