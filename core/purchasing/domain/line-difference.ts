import { parseDecimal } from '@loomtiq/decimal';
import { acceptedQuantity, type DiscrepancyLine } from './accepted-quantity';
import { checkTolerance } from './receipt-tolerance';

/** What was counted of an order line, and the discrepancies recorded for it. */
export interface ExplainedCount {
  readonly counted: string;
  readonly discrepancies: readonly DiscrepancyLine[];
}

/**
 * True when more than `limit` and its over-tolerance would be accepted and no excess is on record.
 * Damaged, wrong and returned goods are taken off first: they are explained and are not posted.
 */
export function acceptsTooMuchUnexplained(
  limit: string,
  { counted, discrepancies }: ExplainedCount,
): boolean {
  const accepted = acceptedQuantity(counted, discrepancies);
  return (
    checkTolerance(limit, accepted).result === 'over' &&
    !discrepancies.some(({ kind }) => kind === 'excess')
  );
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
