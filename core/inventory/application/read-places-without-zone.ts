import {
  placesWithoutZoneQuerySchema,
  placesWithoutZoneSchema,
  type PlacesWithoutZone,
} from '@loomtiq/contracts';
import { decodeLocationCursor, encodeLocationCursor } from '../domain/page-cursor';
import { resolvePlaceRule } from '../domain/place-rule-resolution';
import { findPlacesWithoutOwnZone } from '../infra/place-rule-repository';
import { findRulesOfBranches } from '../infra/suggestion-queries';
import { rulesByBranch } from './place-rules';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

/**
 * One page of the places no zone applies to, neither their own nor one from a place above
 * (ADR-0034 D2), by path. The capacity is the one that applies. Two statements, whatever the
 * number of places.
 */
export async function readPlacesWithoutZone(
  reader: InventoryReader,
  query: unknown,
): Promise<PlacesWithoutZone> {
  const { pageSize, pageToken } = parseQuery(placesWithoutZoneQuerySchema, query);
  const after = decodeLocationCursor(pageToken);
  return readInScope(reader, async (tx) => {
    const places = await findPlacesWithoutOwnZone(tx, after);
    const branchIds = [...new Set(places.map((place) => place.branchId))];
    const rules = rulesByBranch(await findRulesOfBranches(tx, branchIds));
    const unzoned = places.flatMap(({ id, branchId, ...place }) => {
      const rule = resolvePlaceRule(place.path, rules.get(branchId) ?? new Map());
      const zoneKey = rule?.zoneKey ?? null;
      if (zoneKey !== null) {
        return [];
      }
      return [{ ...place, locationId: id, zoneKey, capacityUnits: rule?.capacityUnits ?? null }];
    });
    const rows = unzoned.slice(0, pageSize);
    const last = rows[rows.length - 1];
    return placesWithoutZoneSchema.parse({
      rows,
      nextPageToken:
        unzoned.length > pageSize && last !== undefined
          ? encodeLocationCursor({ path: last.path, locationId: last.locationId })
          : null,
    });
  });
}
