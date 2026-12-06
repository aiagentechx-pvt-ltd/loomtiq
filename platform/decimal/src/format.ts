/** Intl accepts decimal strings at runtime and keeps them exact; the bundled typings only list numbers. */
export function formatExact(formatter: Intl.NumberFormat, value: string): string {
  return (formatter as unknown as { format(input: string): string }).format(value);
}

// Unbounded is safe: the keys are locales times decimal places, a small finite set.
const formatters = new Map<string, Intl.NumberFormat>();

/** Format a decimal string with locale grouping and a fixed number of decimals. It never rounds through a JavaScript number. */
export function formatDecimal(value: string, locale: string, decimals: number): string {
  const cacheKey = `${locale}|${decimals}`;
  let formatter = formatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(cacheKey, formatter);
  }
  return formatExact(formatter, value);
}
