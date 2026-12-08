import { masterPartyLimits, type ItemData, type MasterPartyData } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findItemsByCodes, findItemsByIds } from '../infra/item-repository';
import { findPartiesByCodes, findPartiesByIds } from '../infra/party-repository';
import { invalid } from './deps';
import { toItemData, toPartyData } from './map';

function assertWithinLimit(field: 'ids' | 'codes', values: readonly string[]): void {
  if (values.length > masterPartyLimits.lookupIdsMax) {
    throw invalid(field, `Look up at most ${masterPartyLimits.lookupIdsMax} ${field} at a time.`);
  }
}

/** Parties by id, one query. Unknown ids are left out. */
export async function readPartiesByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<MasterPartyData[]> {
  assertWithinLimit('ids', ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findPartiesByIds(tx, ids)).map(toPartyData);
}

/** Items by id, one query. Unknown ids are left out. */
export async function readItemsByIds(tx: AppDatabase, ids: readonly string[]): Promise<ItemData[]> {
  assertWithinLimit('ids', ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findItemsByIds(tx, ids)).map(toItemData);
}

/** Parties by code, ignoring case, one query. Unknown codes are left out. */
export async function readPartiesByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<MasterPartyData[]> {
  assertWithinLimit('codes', codes);
  if (codes.length === 0) {
    return [];
  }
  return (await findPartiesByCodes(tx, codes)).map(toPartyData);
}

/** Items by code, ignoring case, one query. Unknown codes are left out. */
export async function readItemsByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<ItemData[]> {
  assertWithinLimit('codes', codes);
  if (codes.length === 0) {
    return [];
  }
  return (await findItemsByCodes(tx, codes)).map(toItemData);
}
