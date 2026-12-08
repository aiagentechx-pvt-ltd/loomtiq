export interface CalendarParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function parts(date: Date, timeZone: string): CalendarParts {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const part = formatted.find((item) => item.type === type);
    return Number(part?.value ?? '0');
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function asDate(input: string | Date): Date {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid UTC timestamp');
  }
  return date;
}

/** `26 Oct 2026` in the branch time zone. */
export function formatBranchDate(input: string | Date, timeZone: string): string {
  const { day, month, year } = parts(asDate(input), timeZone);
  const name = months[month - 1];
  if (!name) {
    throw new Error('Invalid month');
  }
  return `${day} ${name} ${year}`;
}

/** 24-hour `09:14` in the branch time zone. */
export function formatBranchTime(input: string | Date, timeZone: string): string {
  const { hour, minute } = parts(asDate(input), timeZone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** `26 Oct 2026, 09:14` in the branch time zone. */
export function formatBranchDateTime(input: string | Date, timeZone: string): string {
  return `${formatBranchDate(input, timeZone)}, ${formatBranchTime(input, timeZone)}`;
}

/**
 * UTC instant for a calendar date at 00:00 in the branch zone.
 * Iterates once so a DST boundary does not keep the first offset guess.
 */
export function branchCalendarDateToUtc(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): string {
  let utc = Date.UTC(year, month - 1, day, 0, 0, 0);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const zoned = parts(new Date(utc), timeZone);
    const asUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute);
    const desired = Date.UTC(year, month - 1, day, 0, 0);
    utc += desired - asUtc;
  }
  return new Date(utc).toISOString();
}

/** The branch calendar date of an instant, as a plain `YYYY-MM-DD`. */
export function branchPlainDate(input: string | Date, timeZone: string): string {
  const { year, month, day } = parts(asDate(input), timeZone);
  return `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Wall-clock `H:MM` from a duration in seconds (waiting time on site). */
export function formatHoursMinutes(totalSeconds: number): string {
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  return [hours, totalMinutes % MINUTES_PER_HOUR]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * A short "when" for a list of recent things, in the branch time zone: `09:14` on the same day as
 * `now`, the weekday (`Tue`) for the six days before it, and `26 Oct` otherwise.
 */
export function formatBranchRecent(
  input: string | Date,
  now: string | Date,
  timeZone: string,
): string {
  const then = parts(asDate(input), timeZone);
  const today = parts(asDate(now), timeZone);
  const thenDay = Date.UTC(then.year, then.month - 1, then.day);
  const daysAgo = Math.round(
    (Date.UTC(today.year, today.month - 1, today.day) - thenDay) / 86_400_000,
  );
  if (daysAgo === 0) {
    return formatBranchTime(input, timeZone);
  }
  if (daysAgo > 0 && daysAgo < 7) {
    return weekdays[new Date(thenDay).getUTCDay()] as string;
  }
  return `${then.day} ${months[then.month - 1] as string}`;
}
