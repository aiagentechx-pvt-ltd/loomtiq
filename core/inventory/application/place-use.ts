import type { HandlingUnitNode } from '../infra/handling-unit-repository';
import type { StockedKeyRow } from '../infra/suggestion-queries';

/** The unit's outermost unit: itself when nothing holds it. */
function outermostOf(unitId: string, units: ReadonlyMap<string, HandlingUnitNode>): string {
  let current = unitId;
  // A chain longer than the units read would be a loop; stopping there keeps the read finite.
  for (let step = 0; step <= units.size; step += 1) {
    const parentId = units.get(current)?.parentHandlingUnitId ?? null;
    if (parentId === null) {
      return current;
    }
    current = parentId;
  }
  throw new Error(`Handling unit ${unitId} sits in a loop of units.`);
}

/** Outermost handling units at each place plus its loose stock lines, one each (ADR-0034 D4). */
export function usedCounts(
  stockedKeys: readonly StockedKeyRow[],
  units: ReadonlyMap<string, HandlingUnitNode>,
): Map<string, number> {
  const looseLines = new Map<string, number>();
  const outermostUnits = new Map<string, Set<string>>();
  for (const key of stockedKeys) {
    if (key.handlingUnitId === null) {
      looseLines.set(key.locationId, (looseLines.get(key.locationId) ?? 0) + 1);
      continue;
    }
    const atPlace = outermostUnits.get(key.locationId) ?? new Set<string>();
    atPlace.add(outermostOf(key.handlingUnitId, units));
    outermostUnits.set(key.locationId, atPlace);
  }
  const used = new Map(looseLines);
  outermostUnits.forEach((unitIds, placeId) => {
    used.set(placeId, (used.get(placeId) ?? 0) + unitIds.size);
  });
  return used;
}
