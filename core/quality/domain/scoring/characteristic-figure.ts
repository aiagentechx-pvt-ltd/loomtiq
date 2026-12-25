import { parseDecimal, roundExact, type ExactDecimalValue } from '@loomtiq/decimal';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import type { UnitMeasurement } from './method';

/** Multiply by `from` and divide by `to` to convert. Both are 1 when the units are the same. */
interface UnitFactors {
  readonly from: string;
  readonly to: string;
}

/** Null when the unit table does not convert one unit to the other. A unit without a factor converts to itself. */
function factorsBetween(fromUnit: string, toUnit: string): UnitFactors | null {
  if (!isKnownUnit(fromUnit) || !isKnownUnit(toUnit)) {
    return null;
  }
  if (fromUnit === toUnit) {
    return { from: '1', to: '1' };
  }
  const from = unitInfo(fromUnit);
  const to = unitInfo(toUnit);
  if (from.dimension !== to.dimension || from.factor === null || to.factor === null) {
    return null;
  }
  return { from: from.factor, to: to.factor };
}

/** Whether the first unit converts to the second: a scoring method compares only values whose units do. */
export function convertsTo(fromUnit: string, toUnit: string): boolean {
  return factorsBetween(fromUnit, toUnit) !== null;
}

/** Exact on purpose: `convertQuantity` rounds to the unit's decimals, and a figure is rounded only once. */
function exactValueIn(limitUnit: string, measurement: UnitMeasurement): ExactDecimalValue {
  const { characteristicCode, value, unit } = measurement;
  const factors = factorsBetween(unit, limitUnit);
  if (factors === null) {
    throw new RangeError(
      `Characteristic "${characteristicCode}" has its limits in ${limitUnit}, and ${value} ${unit} does not convert to it.`,
    );
  }
  return parseDecimal(value).times(factors.from).dividedBy(factors.to);
}

/** The measurement as a figure in the unit of its limits, rounded once, half-up. */
export function characteristicFigure(
  measurement: UnitMeasurement,
  limitUnit: string,
  resultDecimals: number,
): string {
  return roundExact(exactValueIn(limitUnit, measurement), resultDecimals, 'half-up');
}
