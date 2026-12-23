import type { PlaceRuleView } from '@loomtiq/contracts';
import type { SelectOption } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';
import type { PlaceFinder } from './use-place-search';

/** What the dialog edits. The version is null for a place that has no rule of its own yet. */
export type PlaceRuleDraft = Pick<
  PlaceRuleView,
  'locationId' | 'code' | 'zoneKey' | 'capacityUnits'
> & { version: number | null };

/** A row of the setup screen: a place and what applies to it. The version is null when it has no rule of its own. */
export type PlaceRuleRow = Omit<PlaceRuleView, 'version'> & Pick<PlaceRuleDraft, 'version'>;

/** The reads that let a person find a place with no rule and give it its first one. */
export interface PlaceReads {
  findPlaces: PlaceFinder;
  readRack: InventoryReadApi['placeRack'];
}

/**
 * The first rule of a place, starting from the values it takes from the place above: its own rule
 * replaces those, so starting empty would let a bin in a restricted rack take any stock. The rack
 * read resolves them on the server, within the place's branch; the listed rules cover every branch
 * the person sees, where one path can repeat.
 */
export async function firstRuleOf(
  place: SelectOption<string>,
  readRack: PlaceReads['readRack'],
): Promise<PlaceRuleDraft> {
  const { rack, places } = await readRack(place.value);
  if (rack === null) {
    // A top-level place: nothing above it applies.
    return {
      locationId: place.value,
      code: place.label,
      zoneKey: null,
      capacityUnits: null,
      version: null,
    };
  }
  const onRack = places.find((candidate) => candidate.id === place.value);
  if (onRack?.zoneKey === undefined || onRack.capacityUnits === undefined) {
    throw new Error(`The rack ${rack.path} does not say what applies to its place ${place.label}.`);
  }
  return {
    locationId: place.value,
    code: onRack.code,
    zoneKey: onRack.zoneKey,
    capacityUnits: onRack.capacityUnits,
    version: null,
  };
}
