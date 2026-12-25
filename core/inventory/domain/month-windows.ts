import { addDaysToBusinessDate, addMonthsToBusinessDate, type DateWindow } from '@loomtiq/periods';

const MONTH_PREFIX_LENGTH = 'YYYY-MM-'.length;

function monthStartOf(date: string): string {
  return `${date.slice(0, MONTH_PREFIX_LENGTH)}01`;
}

/** The last calendar months up to the one of the date, oldest first, each with its first and last day. */
export function monthWindowsUpTo(businessDate: string, monthCount: number): DateWindow[] {
  const windows: DateWindow[] = [];
  let from = monthStartOf(businessDate);
  while (windows.length < monthCount) {
    windows.unshift({ from, to: addDaysToBusinessDate(addMonthsToBusinessDate(from, 1), -1) });
    from = monthStartOf(addDaysToBusinessDate(from, -1));
  }
  return windows;
}
