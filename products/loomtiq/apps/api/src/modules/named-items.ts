import { masterPartyLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { readItemsByIds, readPartiesByIds } from '@loomtiq/master-data';
import type { NamedRecord } from '@loomtiq/purchasing';

type ReadNamed = (tx: AppDatabase, ids: readonly string[]) => Promise<readonly NamedRecord[]>;

/**
 * Items or parties by id, for the lines of a document. Callers pass one id per line: each record is
 * asked for once, and master data answers at most `lookupIdsMax` ids per query. Unknown ids are left
 * out.
 */
function namedLookup(readRecords: ReadNamed) {
  return async (tx: AppDatabase, ids: readonly string[]): Promise<Map<string, NamedRecord>> => {
    const distinctIds = [...new Set(ids)];
    const found = new Map<string, NamedRecord>();
    for (let start = 0; start < distinctIds.length; start += masterPartyLimits.lookupIdsMax) {
      const chunk = distinctIds.slice(start, start + masterPartyLimits.lookupIdsMax);
      for (const { id, code, name, active } of await readRecords(tx, chunk)) {
        found.set(id, { id, code, name, active });
      }
    }
    return found;
  };
}

export const itemLookup = (readItems: ReadNamed = readItemsByIds) => namedLookup(readItems);
export const partyLookup = () => namedLookup(readPartiesByIds);
