import type { AppDatabase } from '@loomtiq/db';
import { findUnitsInBranches } from '../infra/suggestion-queries';

/** What a unit is called and where it belongs: no nesting, contents, balances or places. */
export interface HandlingUnitCode {
  readonly id: string;
  readonly code: string;
  readonly typeKey: string;
  readonly branchId: string;
}

/**
 * The code, type key and branch of the asked handling units that sit in the given branches, in one
 * statement whatever the number of ids, inside the caller's transaction. An id that is unknown, of
 * another tenant or of a branch outside `branchIds` is absent. Unlike `describeHandlingUnits` it
 * reads no tree, so a unit with many keys, or in two places, is read like any other.
 */
export async function readHandlingUnitCodes(
  tx: AppDatabase,
  input: { readonly handlingUnitIds: readonly string[]; readonly branchIds: readonly string[] },
): Promise<HandlingUnitCode[]> {
  const units = await findUnitsInBranches(tx, input);
  return [...units.values()].map(({ id, code, typeKey, branchId }) => ({
    id,
    code,
    typeKey,
    branchId,
  }));
}
