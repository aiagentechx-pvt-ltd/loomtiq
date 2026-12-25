import type { LifeSpan } from '@loomtiq/contracts';
import { addDaysToBusinessDate, addMonthsToBusinessDate } from '@loomtiq/periods';

/** Why a lot may not leave (ADR-0038 D4 and D6): it is past its last day, or has too little life left. */
export type LifeProblem = 'expired' | 'life_too_short';

/** The day a lot leaving on `day` must still be good on. A month is a calendar month. */
function lastDayNeeded(day: string, minimum: LifeSpan): string {
  return minimum.unit === 'month'
    ? addMonthsToBusinessDate(day, minimum.amount)
    : addDaysToBusinessDate(day, minimum.amount);
}

/**
 * What stops a lot from leaving on `day`; null when nothing does. The item's own minimum replaces
 * the tenant's. The expiry date is the last day of use, and exactly the minimum is enough.
 * Repeats inventory's `domain/life-left.ts`, because shipping imports no peer: change both together.
 */
export function lifeProblemOf(
  lot: { readonly expiryDate: string | null; readonly itemMinimum: LifeSpan | null },
  { day, tenantMinimum }: { readonly day: string; readonly tenantMinimum: LifeSpan | null },
): LifeProblem | null {
  if (lot.expiryDate === null) {
    return null;
  }
  if (lot.expiryDate < day) {
    return 'expired';
  }
  const minimum = lot.itemMinimum ?? tenantMinimum;
  return minimum !== null && lot.expiryDate < lastDayNeeded(day, minimum) ? 'life_too_short' : null;
}
