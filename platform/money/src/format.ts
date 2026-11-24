import { formatExact } from '@loomtiq/decimal';
import { currencyDecimals } from './currency';
import { type Money, money } from './money';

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
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: checked.currency,
    currencyDisplay: options.display ?? 'symbol',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return formatExact(formatter, checked.amount);
}

