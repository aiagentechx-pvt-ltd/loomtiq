import type { AppDatabase } from '@loomtiq/db';
import { findUnit } from '../infra/unit-repository';
import { businessToday } from './unit-sync';
import { isActiveOn } from './unit-tree';

/** The levels a regional scope assignment may name. A company is a company assignment and a branch a branch one. */
const regionalLevels: ReadonlySet<string> = new Set(['division', 'region_zone', 'region', 'zone']);

/**
 * Of the given ids, those a regional scope assignment may point at on `at`: the unit exists
 * in the caller's tenant, is a division, region zone, region or zone, is not a hidden
 * default, and is active on its business date.
 */
export async function assignableScopeUnits(
  tx: AppDatabase,
  unitIds: readonly string[],
  at: Date,
): Promise<Set<string>> {
  const allowed = new Set<string>();
  for (const id of new Set(unitIds)) {
    const found = await findUnit(tx, id);
    if (!found || found.hidden || !regionalLevels.has(found.level)) {
      continue;
    }
    if (isActiveOn(found, await businessToday(tx, found.id, at))) {
      allowed.add(found.id);
    }
  }
  return allowed;
}

/** Level, code and name of the units that exist, for showing a regional assignment. */
export async function describeScopeUnits(
  tx: AppDatabase,
  unitIds: readonly string[],
): Promise<
  Map<
    string,
    {
      level: 'division' | 'region_zone' | 'region' | 'zone';
      code: string | null;
      name: string | null;
    }
  >
> {
  const described = new Map<
    string,
    {
      level: 'division' | 'region_zone' | 'region' | 'zone';
      code: string | null;
      name: string | null;
    }
  >();
  for (const id of new Set(unitIds)) {
    const found = await findUnit(tx, id);
    if (found && !found.hidden && regionalLevels.has(found.level)) {
      described.set(id, {
        level: found.level as 'division' | 'region_zone' | 'region' | 'zone',
        code: found.displayCode,
        name: found.displayName,
      });
    }
  }
  return described;
}
