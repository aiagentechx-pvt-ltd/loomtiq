import type { AppDatabase } from '@loomtiq/db';
import { unitInfo } from '@loomtiq/quantity';
import { findUnit, findUnitCodes, findUnitsByCodes } from '../infra/repository';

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

export interface UnitByCode {
  id: string;
  code: string;
  standardCode: string;
  decimals: number;
  active: boolean;
}

/**
 * Tenant unit code to its id, standard code, decimals and active flag, in one query.
 * Codes match ignoring case and the key is the code as asked. An unknown code is absent;
 * a retired unit is present with `active: false`.
 */
export async function readUnitsByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<ReadonlyMap<string, UnitByCode>> {
  if (codes.length === 0) {
    return new Map();
  }
  const rows = await findUnitsByCodes(tx, codes);
  const unitsByLowerCode = new Map(rows.map((row) => [row.code.toLowerCase(), row]));
  const unitsByAskedCode = new Map<string, UnitByCode>();
  for (const code of codes) {
    const row = unitsByLowerCode.get(code.toLowerCase());
    if (row) {
      unitsByAskedCode.set(code, { ...row, decimals: unitInfo(row.standardCode).decimals });
    }
  }
  return unitsByAskedCode;
}
