import { compareDecimal, parseDecimal, subtractDecimal } from '@loomtiq/decimal';
import {
  acceptedQuantity,
  claimedShortage,
  postedExcess,
  type DiscrepancyLine,
} from './accepted-quantity';
import { keptOpenQuantity } from './kept-open';
import { checkTolerance } from './receipt-tolerance';

/** What was counted of an order line, and the discrepancies recorded for it. */
export interface ExplainedCount {
  readonly counted: string;
  readonly discrepancies: readonly DiscrepancyLine[];
}

/**
 * True when more than `limit` and its over-tolerance would be accepted and the excess on record is
 * less than what is accepted above `limit`. Damaged, wrong and returned goods are taken off first:
 * they are explained and are not posted.
 */
export function acceptsTooMuchUnexplained(
  limit: string,
  { counted, discrepancies }: ExplainedCount,
): boolean {
  const accepted = acceptedQuantity(counted, discrepancies);
  if (checkTolerance(limit, accepted).result !== 'over') {
    return false;
  }
  return compareDecimal(postedExcess(discrepancies), subtractDecimal(accepted, limit)) < 0;
}

/**
 * True when more is claimed as short than is missing of `expected`: the goods came on another goods
 * receipt after the claim was recorded, or are kept open and still to come. Damaged, wrong and
 * returned goods count as missing, so a claim for the goods they stand in for is not refused.
 */
export function claimsMoreThanMissing(
  expected: string,
  { counted, discrepancies }: ExplainedCount,
): boolean {
  const claimed = claimedShortage(discrepancies);
  const notAccepted = subtractDecimal(expected, acceptedQuantity(counted, discrepancies));
  const missing = subtractDecimal(notAccepted, keptOpenQuantity(discrepancies));
  // What is missing is negative when more is accepted than expected, also with nothing claimed.
  return compareDecimal(claimed, '0') > 0 && compareDecimal(claimed, missing) > 0;
}

/**
 * A difference between counted and expected needs a discrepancy, and a count under the
 * under-tolerance needs a short one. True when the discrepancies do not yet explain it. Whether too
 * much needs an excess one is `acceptsTooMuchUnexplained`.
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
