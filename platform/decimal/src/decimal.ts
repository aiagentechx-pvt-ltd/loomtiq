import Decimal from 'decimal.js';

/**
 * Exact decimal arithmetic (technical plan D14, ADR-0014). No currency, no unit:
 * `@loomtiq/money` and `@loomtiq/quantity` build on it.
 *
 * Callers pass and receive decimal strings. JavaScript numbers are rejected,
 * at the type level because every parameter is a `string`, and at runtime
 * because `parseDecimal` throws for anything that is not a base-10 string.
 *
 * Decimal.js defaults to 20 significant digits, which is too few for a
 * NUMERIC(20,4) amount multiplied by a NUMERIC(20,10) rate. This module uses
 * its own constructor with more precision so Decimal's global settings stay
 * untouched. Rounding is always an explicit argument, never implicit.
 */
export const ExactDecimal = Decimal.clone({ precision: 80 });
export type ExactDecimalValue = InstanceType<typeof ExactDecimal>;

export type RoundMode = 'half-up' | 'half-even';

const DECIMAL_STRING = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const NEGATIVE_ZERO = /^-(0(?:\.0+)?)$/;

/** Parse a base-10 decimal string. Throws `TypeError` for numbers, exponents, blanks and padded zeros. */
export function parseDecimal(value: string): ExactDecimalValue {
  if (typeof value !== 'string' || !DECIMAL_STRING.test(value)) {
    throw new TypeError(
      'Decimal values must be base-10 strings such as "12.50". JavaScript numbers are not accepted.',
    );
  }
  return new ExactDecimal(value);
}

export function roundingOf(mode: RoundMode): Decimal.Rounding {
  if (mode === 'half-up') return ExactDecimal.ROUND_HALF_UP;
  if (mode === 'half-even') return ExactDecimal.ROUND_HALF_EVEN;
  throw new RangeError(`Unknown rounding mode "${String(mode)}". Use "half-up" or "half-even".`);
}

/** Fixed-scale string with no negative zero ("-0.00" becomes "0.00"). */
export function toFixedString(value: ExactDecimalValue, scale: number): string {
  return value.toFixed(scale).replace(NEGATIVE_ZERO, '$1');
}

function assertScale(scale: number): void {
  if (!Number.isInteger(scale) || scale < 0) {
    throw new RangeError('Scale must be a non-negative integer.');
  }
}

/** Round an exact value to `scale` decimal places with an explicit mode. Returns a string padded to `scale`. */
export function roundExact(value: ExactDecimalValue, scale: number, mode: RoundMode): string {
  assertScale(scale);
  return toFixedString(value.toDecimalPlaces(scale, roundingOf(mode)), scale);
}

/** Round a decimal string to `scale` decimal places with an explicit mode. */
export function roundDecimal(value: string, scale: number, mode: RoundMode): string {
  return roundExact(parseDecimal(value), scale, mode);
}

/**
 * Validate a decimal string against a NUMERIC(precision, scale) column.
 * Extra decimals are rejected rather than rounded. Returns the string padded to `scale`.
 */
export function fixedDecimal(
  value: string,
  precision: number,
  scale: number,
  label: string,
): string {
  const parsed = parseDecimal(value);
  const places = parsed.decimalPlaces();
  if (places > scale) {
    throw new RangeError(
      `${label} has ${places} decimal places but at most ${scale} are allowed. Round explicitly first.`,
    );
  }
  const fixed = toFixedString(parsed, scale);
  const digits = fixed.replace('-', '').replace('.', '').replace(/^0+(?=\d)/, '');
  if (digits.length > precision) {
    throw new RangeError(`${label} exceeds NUMERIC(${precision},${scale}).`);
  }
  return fixed;
}

/** Three-way comparison of two decimal strings. */
export function compareDecimal(left: string, right: string): -1 | 0 | 1 {
  const order = parseDecimal(left).comparedTo(parseDecimal(right));
  return order < 0 ? -1 : order > 0 ? 1 : 0;
}

/** Exact, unrounded decimal string without exponent or negative zero. */
export function plainString(value: ExactDecimalValue): string {
  return toFixedString(value, value.decimalPlaces());
}

export function addDecimal(left: string, right: string): string {
  return plainString(parseDecimal(left).plus(parseDecimal(right)));
}

export function subtractDecimal(left: string, right: string): string {
  return plainString(parseDecimal(left).minus(parseDecimal(right)));
}
