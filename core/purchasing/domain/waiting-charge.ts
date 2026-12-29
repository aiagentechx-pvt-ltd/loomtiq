import type { WaitingStatus, WaitingTerms } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { type Money, moneyFromExact } from '@loomtiq/money';
import type { UnloadingFact } from './unloading-state';

export interface WaitingChargeResult {
  readonly chargeableMinutes: number;
  readonly amount: Money;
}

const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Whole seconds between two instants; an end before the beginning (clock mismatch) gives 0. */
function secondsBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MILLISECONDS_PER_SECOND));
}

/** Seconds from gate-in to the first unloading start; a start before gate-in (clock mismatch) gives 0. */
export function waitingSeconds(gateInAt: Date, firstStartAt: Date): number {
  return secondsBetween(gateInAt, firstStartAt);
}

/** Seconds a vehicle was held at the gate before it was let in. They are never charged. */
export function heldSeconds(stoppedAt: Date, gateInAt: Date): number {
  return secondsBetween(stoppedAt, gateInAt);
}

/**
 * Whole minutes of waiting beyond the free time (seconds are dropped), and the hourly rate for
 * those minutes, rounded once half-up to the currency's decimals.
 */
export function waitingCharge(seconds: number, terms: WaitingTerms): WaitingChargeResult {
  const waitedMinutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const chargeableMinutes = Math.max(0, waitedMinutes - terms.freeMinutes);
  const exactAmount = parseDecimal(terms.ratePerHour.amount)
    .times(chargeableMinutes)
    .dividedBy(MINUTES_PER_HOUR);
  return {
    chargeableMinutes,
    amount: moneyFromExact(exactAmount, terms.ratePerHour.currency, 'half-up'),
  };
}

/**
 * The earliest `start` across the receipts' events; pauses and resumes are ignored. Null when none
 * started. A start before `notBefore` is ignored: a clock mismatch must not shorten the waiting.
 */
export function firstUnloadingStart(
  eventsByReceipt: readonly (readonly UnloadingFact[])[],
  notBefore?: Date,
): Date | null {
  let earliest: Date | null = null;
  for (const event of eventsByReceipt.flat()) {
    if (event.action !== 'start') {
      continue;
    }
    if (notBefore && event.at.getTime() < notBefore.getTime()) {
      continue;
    }
    if (!earliest || event.at < earliest) {
      earliest = event.at;
    }
  }
  return earliest;
}

/**
 * Where a visit is: `unloaded` once every expected receipt of it has a goods receipt confirmed since
 * its gate-in, `unloading` once any unloading has started since then, `waiting` before that.
 */
export function waitingPhase(
  firstStartAt: Date | null,
  everyReceiptConfirmed: boolean,
): WaitingStatus['phase'] {
  if (everyReceiptConfirmed) {
    return 'unloaded';
  }
  return firstStartAt ? 'unloading' : 'waiting';
}
