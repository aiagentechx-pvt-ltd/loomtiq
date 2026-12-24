import { formatDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { Score } from '@loomtiq/contracts';

/** The figures the four-point method returns for a unit. */
export const measureCodes = { total: 'points_total', figure: 'points_per_area' } as const;

export type ScoreMeasure = Score['measures'][number];

/** Language of the digit grouping until the branch language is available to screens. */
const DISPLAY_LOCALE = 'en';

export function measureOf(score: Score | null, code: string): ScoreMeasure | undefined {
  return score?.measures.find((measure) => measure.code === code);
}

/** The figure with the decimals the standard shows it in. */
export function measureText(measure: ScoreMeasure): string {
  return formatDecimal(measure.value, DISPLAY_LOCALE, measure.decimals);
}

/** A limit as it was set, without the zeros the store adds: 40, or 28.5. */
export function limitText(limit: string): string {
  return plainString(parseDecimal(limit));
}
