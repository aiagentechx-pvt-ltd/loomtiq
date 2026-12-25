import type { LifeSpan } from '@loomtiq/contracts';
import { addLifeSpan, isExpired } from './lot-expiry';

/** Whether less life than the minimum is left. Exactly the minimum is enough. */
function hasLessLifeThan(expiryDate: string, today: string, minimum: LifeSpan): boolean {
  return addLifeSpan(today, minimum) > expiryDate;
}

/** Whether a lot has expired, or has less life left than the minimum when there is one. */
export function isShortLife(expiryDate: string, today: string, minimum: LifeSpan | null): boolean {
  return (
    isExpired(expiryDate, today) ||
    (minimum !== null && hasLessLifeThan(expiryDate, today, minimum))
  );
}
