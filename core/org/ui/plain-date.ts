/**
 * Business dates are plain YYYY-MM-DD values at the branch. The screens show them with
 * the shared formatter (`26 Oct 2026`) until DD/MM/YYYY arrives.
 * `DateField` speaks UTC instants in the branch time zone, so these helpers convert at
 * the edge and the contracts keep plain dates.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-04-01` as `1 Apr 2026`. A plain date has no time zone, so nothing shifts. */
export function formatPlainDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return date;
  }
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : date;
}

/** The calendar date of an instant in a time zone, as YYYY-MM-DD. */
export function instantToPlainDate(utc: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(utc));
}

/** An instant that falls on this calendar date in the time zone, for `DateField`. */
export function plainDateToInstant(date: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return null;
  }
  const noon = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  for (const shift of [0, -12, 12, -24, 24]) {
    const candidate = new Date(noon + shift * 3_600_000).toISOString();
    if (instantToPlainDate(candidate, timeZone) === date) {
      return candidate;
    }
  }
  return null;
}

/** Today in the time zone, as YYYY-MM-DD. */
export function todayPlainDate(timeZone: string, now: Date = new Date()): string {
  return instantToPlainDate(now.toISOString(), timeZone);
}
