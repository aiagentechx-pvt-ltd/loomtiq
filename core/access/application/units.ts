import type { AppDatabase } from '@loomtiq/db';

/**
 * Org units stay behind this port. The access module does not import `@loomtiq/org`.
 * `assignable` returns the ids a regional (`unit`) assignment may point at today: the unit
 * exists in the caller's tenant, is a division, region zone, region or zone, is not a hidden
 * default, and is active. It reads under the transaction's row-level security.
 */
export interface UnitDescription {
  readonly level: 'division' | 'region_zone' | 'region' | 'zone';
  readonly code: string | null;
  readonly name: string | null;
}

export interface UnitDirectory {
  /** Level, code and name for the units that exist, so an assignment can be shown. Unknown ids are left out. */
  describe(
    tx: AppDatabase,
    unitIds: readonly string[],
  ): Promise<ReadonlyMap<string, UnitDescription>>;
  assignable(tx: AppDatabase, unitIds: readonly string[]): Promise<ReadonlySet<string>>;
}
