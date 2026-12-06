import { formatExact } from '@loomtiq/decimal';
import { currencyDecimals } from './currency';
import { type Money, money } from './money';

// Unbounded is safe: the keys are locales times currencies times three display styles, a small finite set.
// Decimals follow the currency, so they need no key of their own.
const formatters = new Map<string, Intl.NumberFormat>();

/**
 * Format money for display with the caller's locale, for example `en` groups digits in threes and
 * `en-IN` in its own pattern (`12,34,567`). The amount is already at the currency's decimal places,
 * so formatting never rounds. Intl receives
 * the decimal string, not a JavaScript number, so large values stay exact.
 */
export function formatMoney(
  value: Money,
  locale: string,
  options: { display?: 'symbol' | 'code' | 'name' } = {},
): string {
  const checked = money(value.amount, value.currency);
  const decimals = currencyDecimals(checked.currency);
  const display = options.display ?? 'symbol';
  const cacheKey = `${locale}|${checked.currency}|${display}`;
  let formatter = formatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: checked.currency,
      currencyDisplay: display,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(cacheKey, formatter);
  }
  return formatExact(formatter, checked.amount);
}

