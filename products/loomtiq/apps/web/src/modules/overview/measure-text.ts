/**
 * Dashboard figures are held as whole tenths, of an hour or of a percent. The change between two
 * periods then always equals the difference of the two figures as they are shown.
 */

const MINUTES_PER_TENTH_OF_HOUR = 6;
const TENTHS_PER_UNIT = 10;
/** A whole is 100 percent. */
const TENTHS_OF_PERCENT_PER_WHOLE = 1000;

/** Null when there was nothing to take a median of. */
export function tenthsOfHours(minutes: number | null): number | null {
  return minutes === null ? null : Math.round(minutes / MINUTES_PER_TENTH_OF_HOUR);
}

/** The part as a percentage of the whole. Null when there is no whole to measure. */
export function tenthsOfPercent(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part * TENTHS_OF_PERCENT_PER_WHOLE) / whole);
}

/** "31.5" for 315 tenths. */
export function tenthsText(tenths: number): string {
  return (tenths / TENTHS_PER_UNIT).toFixed(1);
}

/** "4,820": thousands are grouped, so that a large count reads at a glance. */
export function countText(count: number): string {
  return count.toLocaleString('en-US');
}

export interface MeasureChange {
  direction: 'up' | 'down' | 'same';
  /** How far apart the two figures are, never below zero. */
  tenths: number;
}

/** The change from the period before. Null when either period has no figure. */
export function changeBetween(
  current: number | null,
  previous: number | null,
): MeasureChange | null {
  if (current === null || previous === null) {
    return null;
  }
  if (current === previous) {
    return { direction: 'same', tenths: 0 };
  }
  return {
    direction: current > previous ? 'up' : 'down',
    tenths: Math.abs(current - previous),
  };
}
