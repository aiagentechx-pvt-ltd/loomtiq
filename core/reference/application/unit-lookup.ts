import type { AppDatabase } from '@loomtiq/db';
import { findUnit, findUnitCodes } from '../infra/repository';

/** An existence check: a unit of another tenant is hidden by row-level security, so it is false. */
export async function isActiveUnit(tx: AppDatabase, unitId: string): Promise<boolean> {
  const unit = await findUnit(tx, unitId);
  return unit?.active === true;
}

/** Unit id to unit code, in one query. An unknown id is absent; a retired unit is present. */
export async function readUnitCodes(
  tx: AppDatabase,
  unitIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (unitIds.length === 0) {
    return new Map();
  }
  return findUnitCodes(tx, unitIds);
}
