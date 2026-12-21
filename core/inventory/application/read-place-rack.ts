import { placeRackSchema, type PlaceRack } from '@loomtiq/contracts';
import { z } from 'zod';
import {
  findLocationNames,
  findPlaceRackLocation,
  findPlacesFrozenByCount,
  findPlacesInUse,
  findRackAndPlaces,
} from '../infra/place-rack-queries';
import { readInScope, type InventoryReader } from './read-deps';

/**
 * The rack of a place and every place on it, with occupancy and the count lock. Null when the
 * place is not in the caller's scope. A place with no rack gives a null rack and no places.
 * Each read is one statement, so the count does not grow with the places.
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
    const [parentNames, inUse, frozen] = await Promise.all([
      findLocationNames(tx, rack.parentId === null ? [] : [rack.parentId]),
      findPlacesInUse(tx, placeIds),
      findPlacesFrozenByCount(tx, placeIds),
    ]);
    return placeRackSchema.parse({
      rack: {
        id: rack.id,
        code: rack.code,
        name: rack.name,
        path: rack.path,
        parentName: rack.parentId === null ? null : (parentNames.get(rack.parentId) ?? null),
      },
      places: places.map((place) => ({
        id: place.id,
        code: place.code,
        name: place.name,
        occupancy: inUse.has(place.id) ? 'in_use' : 'empty',
        lockedForCount: frozen.has(place.id),
      })),
    });
  });
}
