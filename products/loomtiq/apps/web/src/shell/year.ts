import type { FinancialYear } from '@loomtiq/contracts';
import type { HeldYear } from '../session/tab-year';

/** The year a tab starts in: the current year, else the newest open one, else the newest. */
export function defaultYear(years: readonly FinancialYear[]): FinancialYear | undefined {
  return (
    years.find((year) => year.isCurrent) ?? years.find((year) => year.state === 'open') ?? years[0]
  );
}

/**
 * The tab's year from the company's years (newest first) and the year the tab holds.
 * - A held year still in the list stays, open or closed.
 * - A held year not in the list (first load, or a branch of another company) gives way to the
 *   default, silently.
 * - A held year that was open when the tab took it and is now closed gives way to the default, and
 *   `moved` names it, so the move is never silent. A closed year taken on purpose stays.
 */
export function resolveYear(
  years: readonly FinancialYear[],
  held: HeldYear | null,
): { year: FinancialYear; moved: FinancialYear | null } | null {
  const fallback = defaultYear(years);
  if (!fallback) {
    return null;
  }
  const kept = held ? years.find((year) => year.id === held.id) : undefined;
  if (!kept) {
    return { year: fallback, moved: null };
  }
  if (held?.open && kept.state === 'closed' && fallback.id !== kept.id) {
    return { year: fallback, moved: kept };
  }
  return { year: kept, moved: null };
}
