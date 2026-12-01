import { parseDecimal } from '@loomtiq/decimal';
import type { DiscrepancyLine } from './accepted-quantity';
import { checkTolerance } from './receipt-tolerance';

/**
 * A difference between counted and expected needs a discrepancy, and a count under the
 * under-tolerance needs a short one. True when the discrepancies do not yet explain it.
 */
export function differenceNeedsDiscrepancy(
  expected: string,
  counted: string,
  discrepancies: readonly DiscrepancyLine[],
): boolean {
  if (parseDecimal(expected).eq(parseDecimal(counted))) {
    return false;
  }
  if (checkTolerance(expected, counted).result === 'under') {
    return !discrepancies.some((discrepancy) => discrepancy.kind === 'short');
  }
  return discrepancies.length === 0;
}
