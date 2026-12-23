import { masterPartyLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { readItemsByIds } from '@loomtiq/master-data';
import type { NamedRecord } from '@loomtiq/purchasing';

type ReadItems = (tx: AppDatabase, ids: readonly string[]) => Promise<readonly NamedRecord[]>;

/**
 * Items by id, for the lines of a document. Callers pass one id per line: each item is asked for
 * once, and master data answers at most `lookupIdsMax` ids per query. Unknown ids are left out.
 */
export function itemLookup(readItems: ReadItems = readItemsByIds) {
  return async (tx: AppDatabase, ids: readonly string[]): Promise<Map<string, NamedRecord>> => {
    const distinctIds = [...new Set(ids)];
    const found = new Map<string, NamedRecord>();
    for (let start = 0; start < distinctIds.length; start += masterPartyLimits.lookupIdsMax) {
      const chunk = distinctIds.slice(start, start + masterPartyLimits.lookupIdsMax);
      for (const { id, code, name, active } of await readItems(tx, chunk)) {
        found.set(id, { id, code, name, active });
      }
    }
    return found;
  };
}
