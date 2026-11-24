/** Intl accepts decimal strings at runtime and keeps them exact; the bundled typings only list numbers. */
export function formatExact(formatter: Intl.NumberFormat, value: string): string {
  return (formatter as unknown as { format(input: string): string }).format(value);
}

/** Format a decimal string with locale grouping and a fixed number of decimals. It never rounds through a JavaScript number. */
export function formatDecimal(value: string, locale: string, decimals: number): string {
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return formatExact(formatter, value);
}
