import { masterPartyLimits, type ItemData, type MasterPartyData } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findItemsByIds } from '../infra/item-repository';
import { findPartiesByIds } from '../infra/party-repository';
import { invalid } from './deps';
import { toItemData, toPartyData } from './map';

const tooManyIds = `Look up at most ${masterPartyLimits.lookupIdsMax} ids at a time.`;

function assertWithinLimit(ids: readonly string[]): void {
  if (ids.length > masterPartyLimits.lookupIdsMax) {
    throw invalid('ids', tooManyIds);
  }
}

/** Parties by id, one query. Unknown ids are left out. */
export async function readPartiesByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<MasterPartyData[]> {
  assertWithinLimit(ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findPartiesByIds(tx, ids)).map(toPartyData);
}

/** Items by id, one query. Unknown ids are left out. */
export async function readItemsByIds(tx: AppDatabase, ids: readonly string[]): Promise<ItemData[]> {
  assertWithinLimit(ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findItemsByIds(tx, ids)).map(toItemData);
}
