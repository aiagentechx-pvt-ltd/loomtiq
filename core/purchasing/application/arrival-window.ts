import type { InboundBoardQuery } from '@loomtiq/contracts';
import { addDays } from '../domain/plain-date';
import { invalid } from './errors';
import type { PurchasingReadCaller } from './read-support';

type ArrivalWindow = NonNullable<InboundBoardQuery['arrivalWindow']>;

/** "Next 7 days" is today and the six days after it. */
const NEXT_DAYS_AFTER_TODAY = 6;

/** The business date of the caller's active branch, as the host supplies it. */
export async function businessDateFor(
  caller: PurchasingReadCaller,
  field: string,
): Promise<string> {
  if (!caller.businessDateOf) {
    throw invalid(field, 'The host gave no business date, so this cannot be worked out.');
  }
  if (!caller.activeBranchId) {
    throw invalid(field, 'Choose a branch: the business date is the date at the branch.');
  }
  return caller.businessDateOf(caller.activeBranchId);
}

/** The business date when the host supplies one and a branch is active; otherwise null. */
export function businessDateIfKnown(caller: PurchasingReadCaller): Promise<string | null> {
  if (!caller.businessDateOf || !caller.activeBranchId) {
    return Promise.resolve(null);
  }
  return caller.businessDateOf(caller.activeBranchId);
}

/** The date bounds of a window. `overdue` has no lower bound and ends before the business date. */
export function boundsOf(window: ArrivalWindow, businessDate: string) {
  switch (window) {
    case 'today':
      return { arrivalFrom: businessDate, arrivalTo: businessDate };
    case 'next_7_days':
      return { arrivalFrom: businessDate, arrivalTo: addDays(businessDate, NEXT_DAYS_AFTER_TODAY) };
    case 'overdue':
      return { arrivalBefore: businessDate };
  }
}
