import type { FinancialYear } from '@loomtiq/contracts';
import type { PeriodRow } from '@loomtiq/ui/shell';

/** My Home shows this many periods; the year has the rest. */
const PERIODS_SHOWN = 5;

/**
 * The periods My Home shows for a year: five in date order around the period being worked in, which
 * is the earliest one not closed. In a year with every period closed, the last five. The business
 * date is not used: `GET /auth/context` does not carry it yet.
 */
export function periodRows(year: FinancialYear | null): {
  periods: PeriodRow[];
  currentId: string | null;
} {
  if (!year) {
    return { periods: [], currentId: null };
  }
  const all = [...year.periods].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const currentIndex = all.findIndex((period) => period.status !== 'closed');
  const anchor = currentIndex < 0 ? all.length - 1 : currentIndex;
  const start = Math.max(0, Math.min(anchor - 2, all.length - PERIODS_SHOWN));
  return {
    periods: all
      .slice(start, start + PERIODS_SHOWN)
      .map(({ id, label, status }) => ({ id, label, status })),
    currentId: currentIndex < 0 ? null : (all[currentIndex]?.id ?? null),
  };
}
