import { keepOpenDisposition } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { DiscrepancyLine } from './accepted-quantity';

function isKeptOpen(discrepancy: DiscrepancyLine): boolean {
  return discrepancy.disposition === keepOpenDisposition;
}

/** What the discrepancies of a line keep open: goods that are missing now and still expected. */
export function keptOpenQuantity(discrepancies: readonly DiscrepancyLine[]): string {
  const keptOpen = discrepancies
    .filter(isKeptOpen)
    .reduce((total, { quantity }) => total.plus(parseDecimal(quantity)), new ExactDecimal(0));
  return plainString(keptOpen);
}

/**
 * The place, among the discrepancies of a line, of the one that takes the quantity kept open above
 * what is missing (expected less counted). Null when all of it fits.
 */
export function keepOpenBeyondShortage(line: {
  expected: string;
  counted: string;
  discrepancies: readonly DiscrepancyLine[];
}): number | null {
  let missing = ExactDecimal.max(0, parseDecimal(line.expected).minus(parseDecimal(line.counted)));
  for (const [index, discrepancy] of line.discrepancies.entries()) {
    if (!isKeptOpen(discrepancy)) {
      continue;
    }
    missing = missing.minus(parseDecimal(discrepancy.quantity));
    if (missing.isNegative()) {
      return index;
    }
  }
  return null;
}
