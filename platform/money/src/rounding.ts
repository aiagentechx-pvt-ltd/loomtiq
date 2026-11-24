import { currencyDecimals } from './currency';
import { type RoundMode, parseDecimal, roundExact, toFixedString } from '@loomtiq/decimal';
import { type Money, money } from './money';

/**
 * Where rounding happens and how ties break (technical plan D36). This is a
 * tenant setting. The difference between the policy total and the exact total
 * posts to the round-off ledger.
 */
export interface RoundingPolicy {
  scope: 'line' | 'document';
  mode: RoundMode;
}

export interface RoundedLines {
  /** Line amounts after the policy. Per line: rounded. Per document: left exact. */
  lines: string[];
  /** Document total after the policy, at the currency's decimal places. */
  total: string;
  /** Exact sum of the input lines, never rounded. */
  exactTotal: string;
  /** `total - exactTotal`: the amount that goes to round-off. */
  roundOff: string;
}

/**
 * Apply a rounding policy to line amounts, which may carry more decimals than
 * the currency allows (for example quantity times unit price).
 */
export function roundLines(
  amounts: readonly string[],
  currency: string,
  policy: RoundingPolicy,
): RoundedLines {
  const decimals = currencyDecimals(currency);
  const zero = parseDecimal('0');
  const exact = amounts.map((amount) => parseDecimal(amount));
  const exactSum = exact.reduce((sum, value) => sum.plus(value), zero);
  const wide = Math.max(decimals, ...exact.map((value) => value.decimalPlaces()));

  let lines: string[];
  let total: string;
  if (policy.scope === 'line') {
    lines = exact.map((value) => roundExact(value, decimals, policy.mode));
    const sum = lines.reduce((acc, value) => acc.plus(parseDecimal(value)), zero);
    total = toFixedString(sum, decimals);
  } else if (policy.scope === 'document') {
    lines = exact.map((value) => toFixedString(value, Math.max(value.decimalPlaces(), decimals)));
    total = roundExact(exactSum, decimals, policy.mode);
  } else {
    throw new RangeError(`Unknown rounding scope "${String(policy.scope)}".`);
  }

  return {
    lines,
    total,
    exactTotal: toFixedString(exactSum, wide),
    roundOff: toFixedString(parseDecimal(total).minus(exactSum), wide),
  };
}

/**
 * Cash rounding to a currency increment such as 0.05 or 1.00. Rounds to the
 * nearest multiple of `increment` with an explicit tie rule.
 */
export function cashRound(value: Money, increment: string, mode: RoundMode): Money {
  const step = parseDecimal(increment);
  if (!step.gt(0)) {
    throw new RangeError('Cash rounding increment must be positive.');
  }
  const decimals = currencyDecimals(value.currency);
  if (step.decimalPlaces() > decimals) {
    throw new RangeError(`Increment ${increment} has more decimals than ${value.currency} allows.`);
  }
  const multiples = parseDecimal(roundExact(parseDecimal(value.amount).dividedBy(step), 0, mode));
  return money(toFixedString(multiples.times(step), decimals), value.currency);
}
