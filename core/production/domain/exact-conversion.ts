import { plainString, type ExactDecimalValue } from '@loomtiq/decimal';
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

/** How many base units of its dimension one of this unit is. A unit without a factor converts only to itself, so it counts as one. */
export function unitFactor(unit: string): string {
  return (isKnownUnit(unit) ? unitInfo(unit).factor : null) ?? '1';
}

/** A figure before it is rounded, with its unit. */
export interface ExactFigure {
  readonly value: ExactDecimalValue;
  readonly unit: string;
}

/** Not rounded, unlike `convertQuantity`: a figure is rounded only once. Throws when the units do not convert. */
export function exactIn(figure: ExactFigure, toUnit: string): ExactDecimalValue {
  const { value, unit } = figure;
  if (!convertsTo(unit, toUnit)) {
    throw new RangeError(`${plainString(value)} ${unit} does not convert to ${toUnit}.`);
  }
  return value.times(unitFactor(unit)).dividedBy(unitFactor(toUnit));
}
