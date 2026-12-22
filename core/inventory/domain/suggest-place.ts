import { putAwayNoPlaceReasons, putAwaySuggestionReasonKeys } from '@loomtiq/contracts';
import { zoneTakesStatuses, type PlaceZone } from './place-zone';

type NoPlaceReason = (typeof putAwayNoPlaceReasons)[number];
type SuggestionReasonKey = (typeof putAwaySuggestionReasonKeys)[number];

/** An active leaf storage place that no count has frozen, with the rule that applies to it. */
export interface SuggestionPlace {
  readonly id: string;
  readonly code: string;
  readonly path: string;
  readonly zoneKey: string | null;
  readonly capacityUnits: number | null;
  /** Outermost handling units already there; a loose stock line counts one. */
  readonly used: number;
}

export interface SuggestionUnit {
  readonly handlingUnitId: string;
  /** Every status in the unit's tree. */
  readonly statuses: readonly string[];
}

export interface SuggestedPlace extends SuggestionPlace {
  readonly reasonKeys: readonly SuggestionReasonKey[];
}

export interface PlaceSuggestion {
  readonly handlingUnitId: string;
  readonly place: SuggestedPlace | null;
  readonly noPlace: NoPlaceReason | null;
}

function comparePaths(left: SuggestionPlace, right: SuggestionPlace): number {
  if (left.path < right.path) {
    return -1;
  }
  return left.path > right.path ? 1 : 0;
}

function takesStatuses(
  zones: readonly PlaceZone[],
  place: SuggestionPlace,
  statuses: readonly string[],
): boolean {
  return place.zoneKey === null || zoneTakesStatuses(zones, place.zoneKey, statuses);
}

function hasRoom(place: SuggestionPlace, usedByEarlierUnits: number): boolean {
  return place.capacityUnits === null || place.used + usedByEarlierUnits < place.capacityUnits;
}

function reasonKeysOf(place: SuggestionPlace): SuggestionReasonKey[] {
  const reasonKeys: SuggestionReasonKey[] = [];
  if (place.zoneKey !== null) {
    reasonKeys.push('zone_matches_status');
  }
  reasonKeys.push(place.capacityUnits === null ? 'no_limit' : 'has_room');
  return reasonKeys;
}

function whyNoPlace(
  places: readonly SuggestionPlace[],
  zones: readonly PlaceZone[],
  statuses: readonly string[],
): NoPlaceReason {
  if (places.length === 0) {
    return 'nothing_free';
  }
  const anyZoneTakes = places.some((place) => takesStatuses(zones, place, statuses));
  return anyZoneTakes ? 'every_place_full' : 'no_zone_takes_status';
}

/**
 * For each unit, the first place in path order whose zone takes every status in its tree and that
 * has room (ADR-0034 D5). A unit shares the use of the units before it, so one place is never
 * over-filled by one page. Capacity steers; a place with no limit always has room.
 */
export function suggestPlaces(
  units: readonly SuggestionUnit[],
  places: readonly SuggestionPlace[],
  zones: readonly PlaceZone[],
): PlaceSuggestion[] {
  const orderedPlaces = [...places].sort(comparePaths);
  const suggestedCount = new Map<string, number>();
  return units.map((unit) => {
    const chosen = orderedPlaces.find(
      (place) =>
        takesStatuses(zones, place, unit.statuses) &&
        hasRoom(place, suggestedCount.get(place.id) ?? 0),
    );
    if (chosen === undefined) {
      return {
        handlingUnitId: unit.handlingUnitId,
        place: null,
        noPlace: whyNoPlace(orderedPlaces, zones, unit.statuses),
      };
    }
    suggestedCount.set(chosen.id, (suggestedCount.get(chosen.id) ?? 0) + 1);
    return {
      handlingUnitId: unit.handlingUnitId,
      place: { ...chosen, reasonKeys: reasonKeysOf(chosen) },
      noPlace: null,
    };
  });
}
