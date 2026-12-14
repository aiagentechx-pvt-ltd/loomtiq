import type { LocationType } from './location-type';

/** Place types a stock count may cover: those the adjustment movement may touch. */
export const countablePlaceTypes = [
  'storage',
  'staging',
  'quality',
] as const satisfies readonly LocationType[];

export interface CountScopePlace {
  readonly id: string;
  readonly path: string;
  readonly code: string;
  readonly locationType: string;
  readonly active: boolean;
}

export function isCountablePlaceType(locationType: string): boolean {
  return countablePlaceTypes.some((type) => type === locationType);
}

function pathIsUnderNamed(placePath: string, namedPath: string): boolean {
  const place = placePath.toLowerCase();
  const named = namedPath.toLowerCase();
  return place === named || place.startsWith(`${named}/`);
}

function isInNamedScope(place: CountScopePlace, namedPlaces: readonly CountScopePlace[]): boolean {
  if (!place.active || !isCountablePlaceType(place.locationType)) {
    return false;
  }
  return namedPlaces.some((named) => pathIsUnderNamed(place.path, named.path));
}

/** Named places and every active countable place under them by path. */
export function expandCountScope(
  namedPlaces: readonly CountScopePlace[],
  branchPlaces: readonly CountScopePlace[],
): CountScopePlace[] {
  const seen = new Set<string>();
  const scope: CountScopePlace[] = [];
  for (const place of branchPlaces) {
    if (!isInNamedScope(place, namedPlaces) || seen.has(place.id)) {
      continue;
    }
    seen.add(place.id);
    scope.push(place);
  }
  return scope;
}

/** The smaller of the pack limit and the ceiling, or the ceiling when the pack gave none. */
export function stockCountMaxLines(packValue: number | undefined, ceiling: number): number {
  if (packValue === undefined) {
    return ceiling;
  }
  return packValue < ceiling ? packValue : ceiling;
}
