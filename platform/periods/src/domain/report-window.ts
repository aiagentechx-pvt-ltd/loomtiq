import {
  addDaysToBusinessDate,
  assertBusinessDate,
  daysBetween,
  daysSinceMonday,
} from './calendar';

const DAYS_PER_WEEK = 7;
const ROLLING_DAYS = 30;
const MONTHS_PER_QUARTER = 3;

/** The periods a report can be asked for. */
export type ReportPeriod = 'last_30_days' | 'this_week' | 'quarter_to_date';

/** Business dates, both included. */
export interface DateWindow {
  readonly from: string;
  readonly to: string;
}

/** The dates a report covers, and the ones to compare them with. */
export interface ReportWindows {
  readonly current: DateWindow;
  readonly previous: DateWindow;
}

/** The Monday of the week that holds `date`. */
export function weekStartOf(date: string): string {
  return addDaysToBusinessDate(date, -daysSinceMonday(date));
}

/** The Mondays of the last `count` weeks, oldest first. The week of `businessDate` is the last. */
export function weekStartsOf(businessDate: string, count: number): string[] {
  const thisWeek = weekStartOf(businessDate);
  return Array.from({ length: count }, (_, index) =>
    addDaysToBusinessDate(thisWeek, (index + 1 - count) * DAYS_PER_WEEK),
  );
}

/** The dates of a period that ends on `businessDate`. Calendar quarters, not those of a fiscal year. */
export function reportWindowsOf(period: ReportPeriod, businessDate: string): ReportWindows {
  switch (period) {
    case 'last_30_days': {
      const from = addDaysToBusinessDate(businessDate, 1 - ROLLING_DAYS);
      return withPreviousDaysAgo({ from, to: businessDate }, ROLLING_DAYS);
    }
    case 'this_week':
      return withPreviousDaysAgo(
        { from: weekStartOf(businessDate), to: businessDate },
        DAYS_PER_WEEK,
      );
    case 'quarter_to_date':
      return quarterToDate(businessDate);
  }
}

function withPreviousDaysAgo(current: DateWindow, days: number): ReportWindows {
  return {
    current,
    previous: {
      from: addDaysToBusinessDate(current.from, -days),
      to: addDaysToBusinessDate(current.to, -days),
    },
  };
}

function quarterToDate(businessDate: string): ReportWindows {
  const from = quarterStartOf(businessDate);
  const previousQuarterEnd = addDaysToBusinessDate(from, -1);
  const previousFrom = quarterStartOf(previousQuarterEnd);
  const asManyDaysLater = addDaysToBusinessDate(previousFrom, daysBetween(from, businessDate));
  return {
    current: { from, to: businessDate },
    previous: {
      from: previousFrom,
      // The quarter before can be shorter than this one is by now.
      to: asManyDaysLater < previousQuarterEnd ? asManyDaysLater : previousQuarterEnd,
    },
  };
}

function quarterStartOf(date: string): string {
  assertBusinessDate(date);
  const [year = '', month = ''] = date.split('-');
  const firstMonth = Number(month) - ((Number(month) - 1) % MONTHS_PER_QUARTER);
  return `${year}-${String(firstMonth).padStart(2, '0')}-01`;
}
