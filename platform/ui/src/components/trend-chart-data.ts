import { addDecimal, parseDecimal } from '@loomtiq/decimal';

/** One colour and marker for each of the six series the chart tokens define. */
const MAX_SERIES = 6;

export interface TrendSeries {
  label: string;
  /** Decimal strings, one for each category, in category order. Null where there is no value: the chart leaves a gap. */
  values: readonly (string | null)[];
}

/** The most series drawn: the rest are added together into one series named `otherLabel`. */
export function limitSeries(
  series: readonly TrendSeries[],
  otherLabel: string,
): readonly TrendSeries[] {
  if (series.length <= MAX_SERIES) {
    return series;
  }
  const kept = series.slice(0, MAX_SERIES - 1);
  const rest = series.slice(MAX_SERIES - 1);
  const categoryCount = rest[0]?.values.length ?? 0;
  const values = Array.from({ length: categoryCount }, (_, category) =>
    sumOf(rest.map((member) => member.values[category] ?? null)),
  );
  return [...kept, { label: otherLabel, values }];
}

/** Null when there is nothing to add. */
function sumOf(values: readonly (string | null)[]): string | null {
  const present = values.filter((value) => value !== null);
  return present.length === 0 ? null : present.reduce((sum, value) => addDecimal(sum, value));
}

/** A decimal string as a number for drawing only; the shown text stays the string. */
export function drawingNumber(text: string): number {
  return parseDecimal(text).toNumber();
}

/** Every `step`-th category, so axis labels never crowd each other. */
export function thinnedCategories(categories: readonly string[], fit: number): string[] {
  const step = Math.max(1, Math.ceil(categories.length / Math.max(1, fit)));
  return categories.filter((_, index) => index % step === 0);
}
