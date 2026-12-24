import { branchCalendarDateToUtc, branchPlainDate } from '@loomtiq/ui/form';
import type { useBranchClock } from '@loomtiq/ui/shell';

type BranchClock = Pick<ReturnType<typeof useBranchClock>, 'timeZone' | 'formatTime'>;

/** When the stock was read, as typed: a date, and a 24-hour time at the branch. */
export interface TakenAtDraft {
  date: string;
  time: string;
}

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const MS_PER_MINUTE = 60_000;

function minutesOfDay(time: string): number | null {
  const [, hours, minutes] = CLOCK_TIME.exec(time) ?? [];
  return hours === undefined || minutes === undefined
    ? null
    : Number(hours) * MINUTES_PER_HOUR + Number(minutes);
}

export function isClockTime(time: string): boolean {
  return minutesOfDay(time) !== null;
}

/**
 * The instant of a branch date and time, or null while they are not complete or when the clocks
 * skipped that time. A time that comes twice on one day means the earlier one.
 */
export function takenAtOf(
  { date, time }: TakenAtDraft,
  { timeZone, formatTime }: BranchClock,
): string | null {
  const [, year, month, day] = PLAIN_DATE.exec(date) ?? [];
  const minutes = minutesOfDay(time);
  if (minutes === null || day === undefined) {
    return null;
  }
  const dayStart = Date.parse(
    branchCalendarDateToUtc(Number(year), Number(month), Number(day), timeZone),
  );
  const guess = new Date(dayStart + minutes * MS_PER_MINUTE);
  // On a day when the clocks change, the guess is off by the change, and may be on the next day.
  const daysOver = branchPlainDate(guess, timeZone) === date ? 0 : 1;
  const shownMinutes = (minutesOfDay(formatTime(guess)) ?? minutes) + daysOver * MINUTES_PER_DAY;
  const takenAt = new Date(guess.getTime() + (minutes - shownMinutes) * MS_PER_MINUTE);
  const isShownAsTyped =
    formatTime(takenAt) === time && branchPlainDate(takenAt, timeZone) === date;
  return isShownAsTyped ? takenAt.toISOString() : null;
}

/**
 * A copy of the bytes as they are now. The browser cannot read a file that was changed on disk after
 * it was chosen, and then it could never be sent again.
 */
export async function readStockFile(file: File): Promise<File> {
  return new File([await file.arrayBuffer()], file.name, { type: file.type });
}
