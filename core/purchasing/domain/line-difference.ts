import { parseDecimal } from '@loomtiq/decimal';
import type { DiscrepancyLine } from './accepted-quantity';
import { checkTolerance } from './receipt-tolerance';

/**
 * A difference between counted and expected needs a discrepancy. A count under the under-tolerance
 * needs a short one, and a count over the over-tolerance an excess one. True when the discrepancies
 * do not yet explain it.
 */
export function differenceNeedsDiscrepancy(
  expected: string,
  counted: string,
  discrepancies: readonly DiscrepancyLine[],
): boolean {
  if (parseDecimal(expected).eq(parseDecimal(counted))) {
    return false;
  }
  const { result } = checkTolerance(expected, counted);
  if (result === 'within') {
    return discrepancies.length === 0;
  }
  const kind = result === 'under' ? 'short' : 'excess';
  return !discrepancies.some((discrepancy) => discrepancy.kind === kind);
}
