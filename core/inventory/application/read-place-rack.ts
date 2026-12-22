import { placeRackSchema, type PlaceRack } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { z } from 'zod';
import { resolvePlaceRule, type PlaceRuleSetting } from '../domain/place-rule-resolution';
import { readUnitsAndParents } from '../infra/handling-unit-repository';
import {
  findLocationNames,
  findPlaceRackLocation,
  findPlacesFrozenByCount,
  findRackAndPlaces,
  type PlaceRackLocationRow,
} from '../infra/place-rack-queries';
import { findPlaceRulesAtPaths } from '../infra/place-rule-repository';
import { findStockedKeysAtPlaces } from '../infra/suggestion-queries';
import { pathsToRoot } from './place-rules';
import { usedCounts } from './place-use';
import { readInScope, type InventoryReader } from './read-deps';

/** The rules at every place path and ancestor path of the rack, in one read; a rack with no branch has none. */
function findRulesOfPlaces(
  tx: AppDatabase,
  rack: PlaceRackLocationRow,
  places: readonly PlaceRackLocationRow[],
): Promise<ReadonlyMap<string, PlaceRuleSetting>> {
  if (rack.branchId === null) {
    return Promise.resolve(new Map());
  }
  const paths = new Set(places.flatMap((place) => pathsToRoot(place.path)));
  return findPlaceRulesAtPaths(tx, rack.branchId, [...paths]);
}

/** What the screen shows of one place: its use, its count lock and the rule that applies to it. */
function rackPlaceOf(
  place: PlaceRackLocationRow,
  reads: {
    readonly rules: ReadonlyMap<string, PlaceRuleSetting>;
    readonly used: ReadonlyMap<string, number>;
    readonly frozen: ReadonlySet<string>;
  },
) {
  const rule = resolvePlaceRule(place.path, reads.rules);
  const placeUsed = reads.used.get(place.id) ?? 0;
  return {
    id: place.id,
    code: place.code,
    name: place.name,
    occupancy: placeUsed > 0 ? 'in_use' : 'empty',
    lockedForCount: reads.frozen.has(place.id),
    zoneKey: rule?.zoneKey ?? null,
    capacityUnits: rule?.capacityUnits ?? null,
    used: placeUsed,
  };
}

/**
 * The rack of a place and every place on it, with occupancy, the count lock, and the zone, capacity
 * and use of each place. Null when the place is not in the caller's scope. A place with no rack
 * gives a null rack and no places. The statement count follows the depth of the handling units
 * on the rack, never the number of places.
 */
export async function readPlaceRack(
  reader: InventoryReader,
  locationId: string,
): Promise<PlaceRack | null> {
  // Not an id: no such place (Postgres would refuse the value with a 500).
  if (!z.uuid().safeParse(locationId).success) {
    return null;
  }
  return readInScope(reader, async (tx) => {
    const requested = await findPlaceRackLocation(tx, locationId);
    if (requested === null) {
      return null;
    }
    if (requested.parentId === null) {
      return placeRackSchema.parse({ rack: null, places: [] });
    }
    const found = await findRackAndPlaces(tx, {
      rackId: requested.parentId,
      requestedId: locationId,
    });
    const rack = found.find((row) => row.id === requested.parentId);
    if (rack === undefined) {
      throw new Error(`place ${locationId} has parent ${requested.parentId} but it was not found`);
    }
    const places = found.filter((row) => row.id !== rack.id);
    const placeIds = places.map((place) => place.id);
    const [parentNames, stockedKeys, frozen, rules] = await Promise.all([
      findLocationNames(tx, rack.parentId === null ? [] : [rack.parentId]),
      findStockedKeysAtPlaces(tx, placeIds),
      findPlacesFrozenByCount(tx, placeIds),
      findRulesOfPlaces(tx, rack, places),
    ]);
    const units = await readUnitsAndParents(
      tx,
      stockedKeys.flatMap((key) => key.handlingUnitId ?? []),
    );
    const used = usedCounts(stockedKeys, units);
    return placeRackSchema.parse({
      rack: {
        id: rack.id,
        code: rack.code,
        name: rack.name,
        path: rack.path,
        parentName: rack.parentId === null ? null : (parentNames.get(rack.parentId) ?? null),
      },
      places: places.map((place) => rackPlaceOf(place, { rules, used, frozen })),
    });
  });
}
