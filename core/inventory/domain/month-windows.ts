import { addDaysToBusinessDate, type DateWindow } from '@loomtiq/periods';

const MONTH_PREFIX_LENGTH = 'YYYY-MM-'.length;

function monthStartOf(date: string): string {
  return `${date.slice(0, MONTH_PREFIX_LENGTH)}01`;
}

/** The last calendar months, oldest first, each with its first and last day. The last one ends on the date. */
export function monthWindowsUpTo(businessDate: string, monthCount: number): DateWindow[] {
  const windows: DateWindow[] = [];
  let from = monthStartOf(businessDate);
  let to = businessDate;
  while (windows.length < monthCount) {
    windows.unshift({ from, to });
    to = addDaysToBusinessDate(from, -1);
    from = monthStartOf(to);
  }
  return windows;
}
