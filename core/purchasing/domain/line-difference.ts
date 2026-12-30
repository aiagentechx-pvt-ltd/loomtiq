import {
  addDecimal,
  ExactDecimal,
  parseDecimal,
  plainString,
  subtractDecimal,
} from '@loomtiq/decimal';
import {
  acceptedQuantity,
  claimedDamagedOrWrongGoods,
  postedExcess,
  damagedOrWrongGoods,
  type DiscrepancyLine,
} from './accepted-quantity';
import { keptOpenQuantity } from './kept-open';
import { checkTolerance } from './receipt-tolerance';

const NOTHING = '0';

/** What was counted of an order line, and the discrepancies recorded for it. */
export interface ExplainedCount {
  readonly counted: string;
  readonly discrepancies: readonly DiscrepancyLine[];
}

/** The smaller of what is expected and what is open on the order line: no more is due than that. */
export function dueQuantity(expected: string, open: string): string {
  return smallerOf(expected, open);
}

/**
 * How much of `due` no earlier claim asks for already: at most what is open on the order line, less
 * what is still open of its claims (ADR-0025, C5).
 */
export function unclaimedDue(due: string, order: { open: string; openClaims: string }): string {
  return smallerOf(due, neverNegative(subtractDecimal(order.open, order.openClaims)));
}

/**
 * What is accepted above `due` and is not on record as excess; zero within the over-tolerance.
 * Damaged, wrong and returned goods are taken off first: they are explained and are not posted.
 */
export function unexplainedExcess(due: string, { counted, discrepancies }: ExplainedCount): string {
  const accepted = acceptedQuantity(counted, discrepancies);
  if (checkTolerance(due, accepted).result !== 'over') {
    return NOTHING;
  }
  return neverNegative(
    subtractDecimal(subtractDecimal(accepted, due), postedExcess(discrepancies)),
  );
}

/**
 * How much can be claimed as short: what is missing of `due`, less what is kept open and still to
 * come. Damaged and wrong goods count as missing, unless they are claimed themselves: the supplier
 * is asked for the same goods once. An excess entry changes nothing: those goods came.
 */
export function claimableShortage(due: string, count: ExplainedCount): string {
  const { discrepancies } = count;
  const missing = subtractDecimal(due, usableQuantity(count));
  const keptOpenOrClaimed = addDecimal(
    keptOpenQuantity(discrepancies),
    claimedDamagedOrWrongGoods(discrepancies),
  );
  return neverNegative(subtractDecimal(missing, keptOpenOrClaimed));
}

/**
 * How much can be on record as excess: the good pieces above `due`. Damaged and wrong goods are on
 * record already, so they are not taken off once more as excess.
 */
export function recordableExcess(due: string, count: ExplainedCount): string {
  return neverNegative(subtractDecimal(usableQuantity(count), due));
}

/** The counted goods that are neither damaged nor wrong. */
function usableQuantity({ counted, discrepancies }: ExplainedCount): string {
  return neverNegative(subtractDecimal(counted, damagedOrWrongGoods(discrepancies)));
}

function smallerOf(one: string, other: string): string {
  return plainString(ExactDecimal.min(parseDecimal(one), parseDecimal(other)));
}

function neverNegative(quantity: string): string {
  return plainString(ExactDecimal.max(0, parseDecimal(quantity)));
}

/**
 * A difference between counted and expected needs a discrepancy, and a count under the
 * under-tolerance needs a short one. True when the discrepancies do not yet explain it. Whether too
 * much needs an excess one is `unexplainedExcess`.
 */
export function differenceNeedsDiscrepancy(
  expected: string,
  { counted, discrepancies }: ExplainedCount,
): boolean {
  if (parseDecimal(expected).eq(parseDecimal(counted))) {
    return false;
  }
  if (checkTolerance(expected, counted).result === 'under') {
    return !discrepancies.some(({ kind }) => kind === 'short');
  }
  return discrepancies.length === 0;
}
