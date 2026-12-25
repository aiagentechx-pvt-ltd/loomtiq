import type { AppDatabase } from '@loomtiq/db';
import { findItemVariantCopies } from '../infra/item-copy-repository';
import { findLots, findLotsByItemAndCode, type LotName } from '../infra/lot-repository';

type CodesById = ReadonlyMap<string, string>;

const codesOf = (rows: ReadonlyMap<string, { readonly code: string }>): CodesById =>
  new Map([...rows].map(([id, { code }]) => [id, code]));

/** Variant id to variant code, in one query. An id that is unknown or of another tenant is absent. */
export async function readVariantCodes(
  tx: AppDatabase,
  variantIds: readonly string[],
): Promise<CodesById> {
  return codesOf(await findItemVariantCopies(tx, variantIds));
}

/** Lot id to lot code, in one query. An id that is unknown or of another tenant is absent. */
export async function readLotCodes(tx: AppDatabase, lotIds: readonly string[]): Promise<CodesById> {
  return codesOf(await findLots(tx, lotIds));
}

/**
 * Which of these lots are stored already, in one query. Use it when a command states a fact only for
 * a lot it makes. A lot that is not stored, or is another tenant's, is absent.
 */
export async function readStoredLotNames(
  tx: AppDatabase,
  lots: readonly LotName[],
): Promise<LotName[]> {
  const stored = await findLotsByItemAndCode(tx, lots);
  return stored.map(({ itemId, code }) => ({ itemId, code }));
}
