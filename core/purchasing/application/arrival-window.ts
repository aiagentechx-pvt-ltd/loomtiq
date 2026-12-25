import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { InboundBoardQuery } from '@loomtiq/contracts';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { invalid } from './errors';
import type { PurchasingReadCaller } from './read-support';

type ArrivalWindow = NonNullable<InboundBoardQuery['arrivalWindow']>;

/** "Next 7 days" is today and the six days after it. */
const NEXT_DAYS_AFTER_TODAY = 6;

/**
 * The business date of the caller's active branch, as the host supplies it.
 * Refused as a field error when the host gave none, and as outside scope when no branch is active.
 */
export async function businessDateFor(caller: PurchasingReadCaller): Promise<string> {
  if (!caller.businessDateOf) {
    throw invalid('businessDate', 'The host gave no business date, so this cannot be worked out.');
  }
  return caller.businessDateOf(activeBranchOf(caller));
}

/** The caller's active branch; refused as outside scope when there is none. */
export function activeBranchOf(caller: PurchasingReadCaller): string {
  if (!caller.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you read its receipts.',
    );
  }
  return caller.activeBranchId;
}

/** The first and last day of the next 7 days. */
export function nextSevenDaysFrom(businessDate: string) {
  return {
    arrivalFrom: businessDate,
    arrivalTo: addDaysToBusinessDate(businessDate, NEXT_DAYS_AFTER_TODAY),
  };
}

/** The date bounds of a window. `overdue` has no lower bound and ends before the business date. */
export function boundsOf(window: ArrivalWindow, businessDate: string) {
  switch (window) {
    case 'today':
      return { arrivalFrom: businessDate, arrivalTo: businessDate };
    case 'next_7_days':
      return nextSevenDaysFrom(businessDate);
    case 'overdue':
      return { arrivalBefore: businessDate };
  }
}
