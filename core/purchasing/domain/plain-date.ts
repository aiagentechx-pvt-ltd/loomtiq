const DAYS_PER_ERA = 146_097;
const DAYS_FROM_YEAR_ZERO_TO_EPOCH = 719_468;
const DAYS_PER_YEAR_CYCLE = 365;
/** Years count from 1 March, so the leap day is the last day of the year. */
const MARCH = 3;

function daysSinceEpoch(year: number, month: number, day: number): number {
  const shiftedYear = month < MARCH ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400;
  const shiftedMonth = month < MARCH ? month + 9 : month - MARCH;
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * DAYS_PER_YEAR_CYCLE +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * DAYS_PER_ERA + dayOfEra - DAYS_FROM_YEAR_ZERO_TO_EPOCH;
}

function dateFromDays(days: number): string {
  const shifted = days + DAYS_FROM_YEAR_ZERO_TO_EPOCH;
  const era = Math.floor(shifted / DAYS_PER_ERA);
  const dayOfEra = shifted - era * DAYS_PER_ERA;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1_460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      DAYS_PER_YEAR_CYCLE,
  );
  const dayOfYear =
    dayOfEra -
    (yearOfEra * DAYS_PER_YEAR_CYCLE + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth < 10 ? shiftedMonth + MARCH : shiftedMonth - 9;
  const year = era * 400 + yearOfEra + (month < MARCH ? 1 : 0);
  return [
    String(year).padStart(4, '0'),
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

/** A `YYYY-MM-DD` date moved by whole days. Pure calendar arithmetic: no clock, no time zone. */
export function addDays(date: string, days: number): string {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  return dateFromDays(daysSinceEpoch(year, month, day) + days);
}
