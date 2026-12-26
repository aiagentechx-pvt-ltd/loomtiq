import type { CapacityUse } from './nearly-full';

/** A storage place with the zone and the capacity that apply to it. */
export interface ZonedPlace {
  readonly zoneKey: string | null;
  readonly capacityUnits: number | null;
  /** Outermost units in the place. 0 without a capacity: nothing is read for such a place. */
  readonly used: number;
}

/** What the places of one zone hold together. */
export interface FillOfZone {
  /** Null for the places that no zone applies to. */
  readonly zoneKey: string | null;
  /** Outermost units in the places that have a capacity. */
  readonly units: number;
  /** Null, like the share, when no place of the zone has a capacity. */
  readonly capacityUnits: number | null;
  readonly sharePercent: string | null;
  readonly placesWithoutCapacity: number;
}

const TENTHS_OF_PERCENT_PER_WHOLE = 1000;
const TENTHS_PER_PERCENT = 10;

/** The share of the capacity in percent with one decimal. Both are whole counts, not stock. */
function sharePercentOf({ used, capacityUnits }: CapacityUse): string {
  const tenths = Math.round((used * TENTHS_OF_PERCENT_PER_WHOLE) / capacityUnits);
  return (tenths / TENTHS_PER_PERCENT).toFixed(1);
}

function fillOfZone(zoneKey: string | null, places: readonly ZonedPlace[]): FillOfZone {
  const limited = places.flatMap(({ used, capacityUnits }) =>
    capacityUnits === null ? [] : [{ used, capacityUnits }],
  );
  const units = limited.reduce((total, { used }) => total + used, 0);
  const capacityUnits = limited.reduce((total, place) => total + place.capacityUnits, 0);
  const hasCapacity = limited.length > 0;
  return {
    zoneKey,
    units,
    capacityUnits: hasCapacity ? capacityUnits : null,
    sharePercent: hasCapacity ? sharePercentOf({ used: units, capacityUnits }) : null,
    placesWithoutCapacity: places.length - limited.length,
  };
}

/** The zones that have a place, in the order of the keys; other zones next, places without one last. */
export function fillByZone(
  zoneKeys: readonly string[],
  places: readonly ZonedPlace[],
): FillOfZone[] {
  const usedKeys = new Set(places.map(({ zoneKey }) => zoneKey));
  const unlistedKeys = [...usedKeys].filter((key) => key !== null && !zoneKeys.includes(key));
  return [...zoneKeys, ...unlistedKeys, null]
    .filter((zoneKey) => usedKeys.has(zoneKey))
    .map((zoneKey) =>
      fillOfZone(
        zoneKey,
        places.filter((place) => place.zoneKey === zoneKey),
      ),
    );
}
