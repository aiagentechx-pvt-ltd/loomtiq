import { currencyDecimals } from './currency';
import {
  type ExactDecimalValue,
  type RoundMode,
  fixedDecimal,
  parseDecimal,
  roundExact,
  toFixedString,
} from '@loomtiq/decimal';

/** Storage scale of a money column, NUMERIC(20,4) (technical plan D14). */
export const AMOUNT_PRECISION = 20;
export const AMOUNT_SCALE = 4;
/** Storage scale of an exchange-rate column, NUMERIC(20,10). */
export const RATE_PRECISION = 20;
export const RATE_SCALE = 10;

export interface Money {
  /** Exact decimal amount as a string, at the currency's decimal places. */
  amount: string;
  /** Upper-case ISO 4217 code. */
  currency: string;
}

/**
 * Build a Money value. The currency must be known and the amount may not have
 * more decimals than the currency allows (0 for JPY, 2 for USD, 3 for KWD).
 * Trailing zeros are fine, so "100.0000" read from the database is valid JPY.
 */
export function money(amount: string, currency: string): Money {
  const decimals = currencyDecimals(currency);
  const places = parseDecimal(amount).decimalPlaces();
  if (places > decimals) {
    throw new RangeError(
      `${currency} allows ${decimals} decimal places but the amount has ${places}. Round explicitly first.`,
    );
  }
  return { amount: fixedDecimal(amount, AMOUNT_PRECISION, decimals, 'Amount'), currency };
}

/** Money from an exact intermediate value, rounded once with an explicit mode. */
export function moneyFromExact(value: ExactDecimalValue, currency: string, mode: RoundMode): Money {
  return money(roundExact(value, currencyDecimals(currency), mode), currency);
}

/** Amount string at the database scale NUMERIC(20,4). */
export function toStorageAmount(value: Money): string {
  return fixedDecimal(value.amount, AMOUNT_PRECISION, AMOUNT_SCALE, 'Amount');
}

function assertSameCurrency(left: Money, right: Money): void {
  if (left.currency !== right.currency) {
    throw new RangeError(
      `Cannot combine ${left.currency} with ${right.currency}. Convert with a rate first.`,
    );
  }
}

export function addMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  const sum = parseDecimal(left.amount).plus(parseDecimal(right.amount));
  return money(toFixedString(sum, currencyDecimals(left.currency)), left.currency);
}

export function subtractMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  const difference = parseDecimal(left.amount).minus(parseDecimal(right.amount));
  return money(toFixedString(difference, currencyDecimals(left.currency)), left.currency);
}

export function negateMoney(value: Money): Money {
  const negated = parseDecimal(value.amount).negated();
  return money(toFixedString(negated, currencyDecimals(value.currency)), value.currency);
}

/** Multiply by a decimal-string factor (a rate, quantity or percentage) and round once. */
export function multiplyMoney(value: Money, factor: string, mode: RoundMode): Money {
  const product = parseDecimal(value.amount).times(parseDecimal(factor));
  return moneyFromExact(product, value.currency, mode);
}

export function compareMoney(left: Money, right: Money): -1 | 0 | 1 {
  assertSameCurrency(left, right);
  const order = parseDecimal(left.amount).comparedTo(parseDecimal(right.amount));
  return order < 0 ? -1 : order > 0 ? 1 : 0;
}

export function isZeroMoney(value: Money): boolean {
  return parseDecimal(value.amount).isZero();
}

/**
 * Validate an exchange rate: positive, at most 10 decimals, fits NUMERIC(20,10).
 * It is never rounded. Returns the rate padded to 10 decimals.
 */
export function exchangeRate(value: string): string {
  const fixed = fixedDecimal(value, RATE_PRECISION, RATE_SCALE, 'Exchange rate');
  if (parseDecimal(fixed).lte(0)) {
    throw new RangeError('Exchange rate must be positive.');
  }
  return fixed;
}

/**
 * Convert with a rate expressed as units of `toCurrency` per one unit of the
 * source currency. The product is exact and rounded once, to the target
 * currency's decimal places.
 */
export function convertMoney(
  value: Money,
  rate: string,
  toCurrency: string,
  mode: RoundMode,
): Money {
  const exact = parseDecimal(value.amount).times(parseDecimal(exchangeRate(rate)));
  return moneyFromExact(exact, toCurrency, mode);
}

/**
 * Split an amount into parts by ratio without losing a minor unit (largest
 * remainder method). The parts always sum to the original amount. Ties go to
 * the earlier part. Ratios are non-negative decimal strings with a positive sum.
 */
export function allocateMoney(value: Money, ratios: readonly string[]): Money[] {
  if (ratios.length === 0) {
    throw new RangeError('Allocation needs at least one ratio.');
  }
  const decimals = currencyDecimals(value.currency);
  const zero = parseDecimal('0');
  const weights = ratios.map((ratio) => {
    const parsed = parseDecimal(ratio);
    if (parsed.isNegative()) throw new RangeError('Allocation ratios cannot be negative.');
    return parsed;
  });
  const weightTotal = weights.reduce((sum, weight) => sum.plus(weight), zero);
  if (weightTotal.isZero()) {
    throw new RangeError('Allocation ratios must have a positive sum.');
  }

  const scaleUp = parseDecimal('10').pow(decimals);
  const total = parseDecimal(value.amount).times(scaleUp);
  const negative = total.isNegative();
  const magnitude = total.abs();

  const exactShares = weights.map((weight) => magnitude.times(weight).dividedBy(weightTotal));
  const units = exactShares.map((share) => share.floor());
  let leftover = magnitude.minus(units.reduce((sum, part) => sum.plus(part), zero));

  const order = exactShares
    .map((share, index) => ({ index, fraction: share.minus(units[index] ?? zero) }))
    .sort((a, b) => b.fraction.comparedTo(a.fraction) || a.index - b.index);
  for (const { index } of order) {
    if (leftover.lte(0)) break;
    units[index] = (units[index] ?? zero).plus(1);
    leftover = leftover.minus(1);
  }

  return units.map((unit) => {
    const signed = negative ? unit.negated() : unit;
    return money(toFixedString(signed.dividedBy(scaleUp), decimals), value.currency);
  });
}

/** Split an amount into `parts` near-equal shares that sum exactly to the amount. */
export function splitMoney(value: Money, parts: number): Money[] {
  if (!Number.isInteger(parts) || parts < 1) {
    throw new RangeError('Parts must be a positive integer count.');
  }
  return allocateMoney(
    value,
    Array.from({ length: parts }, () => '1'),
  );
}
