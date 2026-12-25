import { isKnownUnit, unitInfo } from '@loomtiq/quantity';

/** Whether the unit table alone converts the first unit to the second. A unit converts to itself. */
export function convertsTo(fromUnit: string, toUnit: string): boolean {
  if (fromUnit === toUnit) {
    return true;
  }
  if (!isKnownUnit(fromUnit) || !isKnownUnit(toUnit)) {
    return false;
  }
  const from = unitInfo(fromUnit);
  const to = unitInfo(toUnit);
  return from.dimension === to.dimension && from.factor !== null && to.factor !== null;
}
