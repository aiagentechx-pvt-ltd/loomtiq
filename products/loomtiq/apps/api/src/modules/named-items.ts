import { masterPartyLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { readItemsByIds, readPartiesByIds, readVariantsByIds } from '@loomtiq/master-data';
import type { ItemRecord, ItemVariantRecord } from '@loomtiq/quality';
import type { NamedRecord } from '@loomtiq/purchasing';

type ReadByIds<Found> = (tx: AppDatabase, ids: readonly string[]) => Promise<readonly Found[]>;

/**
 * Records of master data by id, for the lines of a document. Callers pass one id per line: each
 * record is asked for once, and master data answers at most `lookupIdsMax` ids per query.
 */
export async function readMasterDataByIds<Found>(
  tx: AppDatabase,
  ids: readonly string[],
  readRecords: ReadByIds<Found>,
): Promise<Found[]> {
  const distinctIds = [...new Set(ids)];
  const found: Found[] = [];
  for (let start = 0; start < distinctIds.length; start += masterPartyLimits.lookupIdsMax) {
    const chunk = distinctIds.slice(start, start + masterPartyLimits.lookupIdsMax);
    found.push(...(await readRecords(tx, chunk)));
  }
  return found;
}

/** Items by id, each with its class. Unknown ids are left out. */
export function itemLookup(readItems: ReadByIds<ItemRecord> = readItemsByIds) {
  return async (tx: AppDatabase, ids: readonly string[]): Promise<Map<string, ItemRecord>> => {
    const items = await readMasterDataByIds(tx, ids, readItems);
    return new Map(
      items.map(({ id, code, name, active, itemClass = null }) => [
        id,
        { id, code, name, active, itemClass },
      ]),
    );
  };
}

/** Parties by id. Unknown ids are left out. */
export function partyLookup() {
  return async (tx: AppDatabase, ids: readonly string[]): Promise<Map<string, NamedRecord>> => {
    const parties = await readMasterDataByIds(tx, ids, readPartiesByIds);
    return new Map(parties.map(({ id, code, name, active }) => [id, { id, code, name, active }]));
  };
}

/** Variants by their own ids, active or not. Unknown ids are left out. */
export async function lookupVariants(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, ItemVariantRecord>> {
  const variants = await readMasterDataByIds(tx, ids, readVariantsByIds);
  return new Map(
    variants.map(({ id, itemId, code, label, active }) => [
      id,
      { id, itemId, code, label, active },
    ]),
  );
}
