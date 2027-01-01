import {
  type ExactDecimalValue,
  type RoundMode,
  fixedDecimal,
  parseDecimal,
  roundExact,
  toFixedString,
} from '@loomtiq/decimal';
import { unitDecimals, unitInfo } from './units';

/** Quantity columns are NUMERIC(20,6); measured values NUMERIC(12,3) (technical plan D14). */
export const QUANTITY_PRECISION = 20;
export const QUANTITY_SCALE = 6;
/** Digits a quantity may have before the point: 14. The contracts refuse an entered quantity with more. */
export const QUANTITY_INTEGER_DIGITS = QUANTITY_PRECISION - QUANTITY_SCALE;
export const MEASURED_PRECISION = 12;
export const MEASURED_SCALE = 3;

/**
 * A quantity always carries its unit, as money carries its currency. Values in
 * different units are never added, compared or priced together without an
 * explicit conversion.
 */
export interface Quantity {
  /** Exact decimal string at the unit's decimal places. */
  value: string;
  /** UN/ECE Recommendation 20 code, such as KGM or NAR. */
  unit: string;
}

/**
 * Build a Quantity. The unit must be known and the value may not have more
 * decimals than the unit allows (0 for pieces counted as NAR). Trailing zeros
 * from the database (`'120.000000'`) are accepted.
 */
export function quantity(value: string, unit: string): Quantity {
  const decimals = unitDecimals(unit);
  const places = parseDecimal(value).decimalPlaces();
  if (places > decimals) {
    throw new RangeError(
      `${unit} allows ${decimals} decimal places but the quantity has ${places}. Round explicitly first.`,
    );
  }
  return { value: fixedDecimal(value, QUANTITY_PRECISION, decimals, 'Quantity'), unit };
}

/** Quantity from an exact intermediate value, rounded once with an explicit mode. */
export function quantityFromExact(value: ExactDecimalValue, unit: string, mode: RoundMode): Quantity {
  return quantity(roundExact(value, unitDecimals(unit), mode), unit);
}

/** Value string at the database scale NUMERIC(20,6). */
export function toStorageQuantity(value: Quantity): string {
  return fixedDecimal(quantity(value.value, value.unit).value, QUANTITY_PRECISION, QUANTITY_SCALE, 'Quantity');
}

function assertSameUnit(left: Quantity, right: Quantity): void {
  if (left.unit !== right.unit) {
    throw new RangeError(`Cannot combine ${left.unit} with ${right.unit}. Convert to one unit first.`);
  }
}

export function addQuantity(left: Quantity, right: Quantity): Quantity {
  assertSameUnit(left, right);
  const sum = parseDecimal(left.value).plus(parseDecimal(right.value));
  return quantity(toFixedString(sum, unitDecimals(left.unit)), left.unit);
}

export function subtractQuantity(left: Quantity, right: Quantity): Quantity {
  assertSameUnit(left, right);
  const difference = parseDecimal(left.value).minus(parseDecimal(right.value));
  return quantity(toFixedString(difference, unitDecimals(left.unit)), left.unit);
}

export function compareQuantity(left: Quantity, right: Quantity): -1 | 0 | 1 {
  assertSameUnit(left, right);
  const order = parseDecimal(left.value).comparedTo(parseDecimal(right.value));
  return order < 0 ? -1 : order > 0 ? 1 : 0;
}

export function isZeroQuantity(value: Quantity): boolean {
  return parseDecimal(value.value).isZero();
}

/**
 * Convert within one dimension using the unit table's exact factors, for
 * example GRM to KGM. Rounded once, to the target unit's decimals. Converting
 * across dimensions (pieces to kilograms, bags to kilograms) needs an item's own
 * factor: use {@link convertByFactor}. Conversion happens on write, never on
 * read (technical plan D14).
 */
export function convertQuantity(value: Quantity, toUnit: string, mode: RoundMode): Quantity {
  const from = unitInfo(value.unit);
  const to = unitInfo(toUnit);
  if (from.dimension !== to.dimension || from.factor === null || to.factor === null) {
    throw new RangeError(
      `${from.code} (${from.dimension}) has no fixed conversion to ${to.code} (${to.dimension}). Use the item's conversion factor with convertByFactor.`,
    );
  }
  const exact = parseDecimal(quantity(value.value, value.unit).value)
    .times(parseDecimal(from.factor))
    .dividedBy(parseDecimal(to.factor));
  return quantityFromExact(exact, toUnit, mode);
}

/** A factor between two units, refused where the unit table already relates them or when it is not positive. */
function checkedFactor(fromUnit: string, toUnit: string, factor: string): ExactDecimalValue {
  const from = unitInfo(fromUnit);
  const to = unitInfo(toUnit);
  if (from.dimension === to.dimension && from.factor !== null && to.factor !== null) {
    throw new RangeError(
      `${from.code} and ${to.code} have a fixed relation. Use convertQuantity instead of a factor.`,
    );
  }
  const parsedFactor = parseDecimal(factor);
  if (!parsedFactor.gt(0)) {
    throw new RangeError('Unit conversion factor must be positive.');
  }
  return parsedFactor;
}

/**
 * Convert with an item's own factor: `factor` units of `toUnit` per one unit of
 * the source, such as 50 KGM per XBG for a bag of yarn or 30 H87 per XPU for a carton.
 * The factor comes from the tenant's unit master and is never assumed.
 * Units with a fixed relation must use {@link convertQuantity}, so a mistyped
 * factor cannot contradict the unit table.
 */
export function convertByFactor(
  value: Quantity,
  toUnit: string,
  factor: string,
  mode: RoundMode,
): Quantity {
  const parsedFactor = checkedFactor(value.unit, toUnit, factor);
  const exact = parseDecimal(quantity(value.value, value.unit).value).times(parsedFactor);
  return quantityFromExact(exact, toUnit, mode);
}

export interface DirectedFactorConversion {
  toUnit: string;
  factor: string;
  direction: 'multiply' | 'divide';
  /** At most the decimals of `toUnit`. */
  decimals: number;
  mode: RoundMode;
}

/**
 * Convert with a factor in either direction, such as a lot's density: multiply
 * or divide by the exact factor, then round once, to the caller's decimals. A
 * result that rounds to zero is returned as zero for the caller to refuse.
 * Units with a fixed relation are refused, as by {@link convertByFactor}.
 */
export function convertByDirectedFactor(
  value: Quantity,
  { toUnit, factor, direction, decimals, mode }: DirectedFactorConversion,
): Quantity {
  const parsedFactor = checkedFactor(value.unit, toUnit, factor);
  const allowedDecimals = unitDecimals(toUnit);
  if (decimals > allowedDecimals) {
    throw new RangeError(
      `${toUnit} allows ${allowedDecimals} decimal places, not ${decimals}.`,
    );
  }
  const source = parseDecimal(quantity(value.value, value.unit).value);
  const exact =
    direction === 'multiply' ? source.times(parsedFactor) : source.dividedBy(parsedFactor);
  return quantity(roundExact(exact, decimals, mode), toUnit);
}

/**
 * Catch weight: pieces are counted and traded by weight. The count and the
 * weight are held side by side and neither is derived from the other
 * (technical plan D14). The count is in a count unit, the weight in a mass
 * unit, and they cannot have opposite signs.
 */
export interface CatchWeight {
  count: Quantity;
  weight: Quantity;
}

export function catchWeight(count: Quantity, weight: Quantity): CatchWeight {
  if (unitInfo(count.unit).dimension !== 'count') {
    throw new RangeError(`Catch-weight count must be in a count unit such as NAR, received ${count.unit}.`);
  }
  if (unitInfo(weight.unit).dimension !== 'mass') {
    throw new RangeError(`Catch-weight weight must be in a mass unit such as KGM, received ${weight.unit}.`);
  }
  const pair = { count: quantity(count.value, count.unit), weight: quantity(weight.value, weight.unit) };
  const countValue = parseDecimal(pair.count.value);
  const weightValue = parseDecimal(pair.weight.value);
  if ((countValue.isNegative() && weightValue.gt(0)) || (countValue.gt(0) && weightValue.isNegative())) {
    throw new RangeError('Catch-weight count and weight must not have opposite signs.');
  }
  return pair;
}

export function addCatchWeight(left: CatchWeight, right: CatchWeight): CatchWeight {
  return catchWeight(addQuantity(left.count, right.count), addQuantity(left.weight, right.weight));
}

export function subtractCatchWeight(left: CatchWeight, right: CatchWeight): CatchWeight {
  return catchWeight(
    subtractQuantity(left.count, right.count),
    subtractQuantity(left.weight, right.weight),
  );
}

/** A quality reading, such as moisture in percent or temperature in degrees Celsius. */
export interface Measurement {
  /** Exact decimal string with 3 decimals. */
  value: string;
  unit: string;
}

/** Validate a reading: a known unit and at most 3 decimals, within NUMERIC(12,3). */
export function measurement(value: string, unit: string): Measurement {
  unitInfo(unit);
  return { value: fixedDecimal(value, MEASURED_PRECISION, MEASURED_SCALE, 'Measured value'), unit };
}
