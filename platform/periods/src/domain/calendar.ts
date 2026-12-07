import { PeriodError } from './errors';

const BUSINESS_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A business date is a plain `YYYY-MM-DD` calendar date, never a timestamp. */
export function assertBusinessDate(value: string): void {
  const match = BUSINESS_DATE.exec(value);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const probe = utcDay(year, month, day);
    if (probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day && year >= 1) {
      return;
    }
  }
  throw new PeriodError('invalid_date', 'Date must be a valid YYYY-MM-DD calendar date.');
}

/** The business date `days` after `date` (before it when negative). Calendar arithmetic only: no clock, no time zone. */
export function addDaysToBusinessDate(date: string, days: number): string {
  assertBusinessDate(date);
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  const moved = utcDay(year, month, day + days);
  return isoDate(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate());
}

export interface PeriodDraft {
  readonly periodNo: number;
  readonly startsOn: string;
  readonly endsOn: string;
}

export interface FiscalYearDraft {
  /** Label numbering series use, for example `FY27` for April 2026 to March 2027. */
  readonly label: string;
  /** Calendar year in which the fiscal year ends. Feeds the `{fy:yy}` and `{fy:yyyy}` tokens. */
  readonly endYear: number;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly periods: readonly PeriodDraft[];
}

/**
 * Twelve monthly periods starting in `startMonth` of `startYear`. The label
 * uses the year in which the fiscal year ends, so April 2026 to March 2027 is
 * `FY27` and a January start ends in its own year.
 */
export function buildMonthlyFiscalYear(startMonth: number, startYear: number): FiscalYearDraft {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new PeriodError('invalid_calendar', 'Fiscal year start month must be from 1 to 12.');
  }
  if (!Number.isInteger(startYear) || startYear < 1 || startYear > 9998) {
    throw new PeriodError('invalid_calendar', 'Fiscal year must be a year from 1 to 9998.');
  }
  const periods: PeriodDraft[] = [];
  for (let periodNo = 1; periodNo <= 12; periodNo += 1) {
    const index = startYear * 12 + (startMonth - 1) + (periodNo - 1);
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    periods.push({
      periodNo,
      startsOn: isoDate(year, month, 1),
      endsOn: isoDate(year, month, lastDay),
    });
  }
  const endYear = startMonth === 1 ? startYear : startYear + 1;
  return {
    label: `FY${String(endYear % 100).padStart(2, '0')}`,
    endYear,
    startsOn: periods[0]?.startsOn ?? '',
    endsOn: periods[11]?.endsOn ?? '',
    periods,
  };
}

/** The calendar day at UTC midnight; `day` may overflow into other months. */
function utcDay(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function isoDate(year: number, month: number, day: number): string {
  return [
    String(year).padStart(4, '0'),
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}
