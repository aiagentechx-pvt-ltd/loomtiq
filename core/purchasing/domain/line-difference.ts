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
  removedExcess,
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
 * is asked for the same goods once.
 */
export function claimableShortage(due: string, count: ExplainedCount): string {
  const { discrepancies } = count;
  const missing = subtractDecimal(due, usableOfDue(due, count));
  const keptOpenOrClaimed = addDecimal(
    keptOpenQuantity(discrepancies),
    claimedDamagedOrWrongGoods(discrepancies),
  );
  return neverNegative(subtractDecimal(missing, keptOpenOrClaimed));
}

/**
 * The counted goods that are neither damaged, wrong nor taken off as excess. An excess is taken off
 * only as far as the count is above `due`: recorded as more than that, it names goods that were due
 * and came, and they are not missing.
 */
function usableOfDue(due: string, { counted, discrepancies }: ExplainedCount): string {
  const aboveDue = neverNegative(subtractDecimal(counted, due));
  const excess = smallerOf(removedExcess(discrepancies), aboveDue);
  return neverNegative(
    subtractDecimal(subtractDecimal(counted, excess), damagedOrWrongGoods(discrepancies)),
  );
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
