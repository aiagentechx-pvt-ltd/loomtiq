import { nearlyFullPlacesSchema, placeRuleLimits, type NearlyFullPlaces } from '@loomtiq/contracts';
import { byFullestFirst, isNearlyFull } from '../domain/nearly-full';
import { readPlaceFill } from './place-fill';
import { readInScope, type InventoryReadPorts, type InventoryReader } from './read-deps';

/**
 * The places of the caller's branches whose use reaches the share of the capacity that the pack
 * sets: the fullest ones, and how many there are. Without that share nothing is read or listed.
 */
export async function readNearlyFullPlaces(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'placeZones'>,
): Promise<NearlyFullPlaces> {
  const nearlyFullPercent = ports.placeZones?.().nearlyFullPercent ?? null;
  if (nearlyFullPercent === null) {
    return { nearlyFullPercent, placeCount: 0, places: [] };
  }
  const { branchIds } = await reader.resolver.resolve(reader.auth);
  const fills = await readInScope(reader, (tx) => readPlaceFill(tx, branchIds));
  const nearlyFull = fills
    .filter((place) => isNearlyFull(place, nearlyFullPercent))
    .sort(byFullestFirst);
  return nearlyFullPlacesSchema.parse({
    nearlyFullPercent,
    placeCount: nearlyFull.length,
    places: nearlyFull.slice(0, placeRuleLimits.nearlyFullPlacesMax),
  });
}
