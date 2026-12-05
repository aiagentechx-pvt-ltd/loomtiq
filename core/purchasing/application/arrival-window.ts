import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { InboundBoardQuery } from '@loomtiq/contracts';
import { invalid } from './errors';
import type { PurchasingReadCaller } from './read-support';

type ArrivalWindow = NonNullable<InboundBoardQuery['arrivalWindow']>;

/** "Next 7 days" is today and the six days after it. */
const NEXT_DAYS_AFTER_TODAY = 6;

const ISO_DATE_LENGTH = 10;

/** Calendar arithmetic only: Date.UTC reads neither the clock nor a time zone. */
export function addDays(date: string, days: number): string {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, ISO_DATE_LENGTH);
}

/**
 * The business date of the caller's active branch, as the host supplies it.
 * Refused as a field error when the host gave none, and as outside scope when no branch is active.
 */
export async function businessDateFor(caller: PurchasingReadCaller): Promise<string> {
  if (!caller.businessDateOf) {
    throw invalid('businessDate', 'The host gave no business date, so this cannot be worked out.');
  }
  if (!caller.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you read the inbound board.',
    );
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
