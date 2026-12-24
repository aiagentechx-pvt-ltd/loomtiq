import type { AppDatabase } from '@loomtiq/db';
import { findItemVariantCopies } from '../infra/item-copy-repository';
import { findLots } from '../infra/lot-repository';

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
