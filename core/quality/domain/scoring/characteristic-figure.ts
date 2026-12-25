import { parseDecimal, roundExact, type ExactDecimalValue } from '@loomtiq/decimal';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import type { UnitMeasurement } from './method';

/** Exact on purpose: `convertQuantity` rounds to the unit's decimals, and a figure is rounded only once. */
function exactValueIn(limitUnit: string, measurement: UnitMeasurement): ExactDecimalValue {
  const { characteristicCode, value, unit } = measurement;
  if (unit === limitUnit) {
    return parseDecimal(value);
  }
  const from = isKnownUnit(unit) ? unitInfo(unit) : null;
  const to = unitInfo(limitUnit);
  if (from?.dimension !== to.dimension || from.factor === null || to.factor === null) {
    throw new RangeError(
      `Characteristic "${characteristicCode}" has its limits in ${limitUnit}, and ${value} ${unit} does not convert to it.`,
    );
  }
  return parseDecimal(value).times(from.factor).dividedBy(to.factor);
}

/** The measurement as a figure in the unit of its limits, rounded once, half-up. */
export function characteristicFigure(
  measurement: UnitMeasurement,
  limitUnit: string,
  resultDecimals: number,
): string {
  return roundExact(exactValueIn(limitUnit, measurement), resultDecimals, 'half-up');
}
