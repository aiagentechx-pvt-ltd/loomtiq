import { parseDecimal, type ExactDecimalValue } from '@loomtiq/decimal';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';

/** A measured value: a decimal string with its unit. */
interface MeasuredValue {
  readonly value: string;
  readonly unit: string;
}

/**
 * The value in another unit, or null when the unit table does not convert one to the other. Exact
 * on purpose: `convertQuantity` rounds to the unit's decimals, and a reading is rounded only once.
 */
export function exactValueIn(
  toUnit: string,
  { value, unit }: MeasuredValue,
): ExactDecimalValue | null {
  if (!isKnownUnit(unit) || !isKnownUnit(toUnit)) {
    return null;
  }
  if (unit === toUnit) {
    return parseDecimal(value);
  }
  const from = unitInfo(unit);
  const to = unitInfo(toUnit);
  if (from.dimension !== to.dimension || from.factor === null || to.factor === null) {
    return null;
  }
  return parseDecimal(value).times(from.factor).dividedBy(to.factor);
}
