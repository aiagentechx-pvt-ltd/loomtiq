import type { LifeSpan } from '@loomtiq/contracts';
import { addDaysToBusinessDate, addMonthsToBusinessDate } from '@loomtiq/periods';

/** Where a lot's expiry date came from (ADR-0038 D2): given with the lot, or worked out from a date plus the shelf life. */
export const expirySources = ['stated', 'from_manufacture', 'from_receipt'] as const;

export type ExpirySource = (typeof expirySources)[number];

/** A lot's expiry date and where it came from: both set, or both null. */
export interface LotExpiry {
  readonly expiryDate: string | null;
  readonly expirySource: ExpirySource | null;
}

/**
 * How lots come into stock, which decides what a missing expiry date means (ADR-0038 D2).
 * Only a receipt may count the shelf life from its own date, and never from a day after today at
 * the branch. Opening stock is older than the day it is entered, and a produced lot is dated by its
 * manufacture.
 */
export type LotInflow =
  | { readonly kind: 'receipt'; readonly receiptDate: string }
  | { readonly kind: 'opening_balance' }
  | { readonly kind: 'production' };

/** The business date a life span after `date`. A month is a calendar month. */
export function addLifeSpan(date: string, span: LifeSpan): string {
  return span.unit === 'month'
    ? addMonthsToBusinessDate(date, span.amount)
    : addDaysToBusinessDate(date, span.amount);
}

/**
 * The expiry date a lot gets when it is made (ADR-0038 D2). A stated date wins, then the
 * manufacture date plus the shelf life, then the receipt date plus the shelf life.
 */
export function expiryOfNewLot(lot: {
  stated: string | null;
  manufactureDate: string | null;
  /** Null when the lot does not come from a receipt. */
  receiptDate: string | null;
  shelfLife: LifeSpan | null;
}): LotExpiry {
  const { stated, manufactureDate, receiptDate, shelfLife } = lot;
  if (stated !== null) {
    return { expiryDate: stated, expirySource: 'stated' };
  }
  if (shelfLife !== null && manufactureDate !== null) {
    return {
      expiryDate: addLifeSpan(manufactureDate, shelfLife),
      expirySource: 'from_manufacture',
    };
  }
  if (shelfLife !== null && receiptDate !== null) {
    return { expiryDate: addLifeSpan(receiptDate, shelfLife), expirySource: 'from_receipt' };
  }
  return { expiryDate: null, expirySource: null };
}

/** Whether a lot may no longer be used on `day`. Its expiry date is its last day of use. */
export function isExpired(expiryDate: string | null, day: string): boolean {
  return expiryDate !== null && expiryDate < day;
}

/**
 * Whether a lot must have an expiry date. Opening stock with a shelf life must, and so must a lot
 * that a production report makes, whatever the policy asks: without one nobody would know that it
 * is running out. Output that joins an older lot without a date still posts.
 */
export function needsExpiryDate(lot: {
  expiryRequired: boolean;
  shelfLife: LifeSpan | null;
  inflow: LotInflow;
  /** Whether this posting made the lot. */
  made: boolean;
}): boolean {
  if (lot.expiryRequired) {
    return true;
  }
  if (lot.shelfLife === null) {
    return false;
  }
  return lot.inflow.kind === 'opening_balance' || (lot.inflow.kind === 'production' && lot.made);
}
