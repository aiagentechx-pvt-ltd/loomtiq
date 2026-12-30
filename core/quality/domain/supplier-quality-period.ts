import type { SupplierQualityPeriod } from '@loomtiq/contracts';

const MONTHS_PER_YEAR = 12;

/** The first day of the month that is `months` before the one of `date`. */
function monthStartBefore(date: string, months: number): string {
  const monthsSinceYearZero =
    Number(date.slice(0, 4)) * MONTHS_PER_YEAR + Number(date.slice(5, 7)) - 1 - months;
  const year = Math.floor(monthsSinceYearZero / MONTHS_PER_YEAR);
  const month = (monthsSinceYearZero % MONTHS_PER_YEAR) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

/** This many whole months up to the running one, and the same number right before them. */
export function supplierQualityPeriodOf(
  months: number,
  businessDate: string,
): SupplierQualityPeriod {
  return {
    months,
    startsOn: monthStartBefore(businessDate, months - 1),
    previousStartsOn: monthStartBefore(businessDate, 2 * months - 1),
  };
}

/** Months before the first figure of a branch are not months without lots, so nothing is compared with them. */
export const hasFiguresOfPeriodBefore = (
  { previousStartsOn }: SupplierQualityPeriod,
  figuresStartOn: string | null,
) => figuresStartOn !== null && figuresStartOn <= previousStartsOn;
