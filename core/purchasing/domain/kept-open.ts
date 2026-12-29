import { keepOpenDisposition } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { DiscrepancyLine } from './accepted-quantity';

type Quantity = ReturnType<typeof parseDecimal>;

/** A goods receipt line as the check of its kept quantity needs it. */
export interface CountedLine {
  readonly purchaseOrderLineId: string;
  /** The same on every line of one order line. */
  readonly expectedValue: string;
  readonly countedValue: string;
  readonly discrepancies: readonly {
    readonly disposition: string;
    readonly quantityValue: string;
  }[];
}

/** What the discrepancies of a line keep open: goods that are missing now and still expected. */
export function keptOpenQuantity(discrepancies: readonly DiscrepancyLine[]): string {
  const keptOpen = discrepancies
    .filter((discrepancy) => discrepancy.disposition === keepOpenDisposition)
    .reduce((total, { quantity }) => total.plus(parseDecimal(quantity)), new ExactDecimal(0));
  return plainString(keptOpen);
}

/** What is missing of each order line: expected less everything counted for it, never below zero. */
function missingByOrderLine(lines: readonly CountedLine[]): Map<string, Quantity> {
  const difference = new Map<string, Quantity>();
  for (const line of lines) {
    const before = difference.get(line.purchaseOrderLineId) ?? parseDecimal(line.expectedValue);
    difference.set(line.purchaseOrderLineId, before.minus(parseDecimal(line.countedValue)));
  }
  return new Map([...difference].map(([id, value]) => [id, ExactDecimal.max(0, value)]));
}

/**
 * The place of the first discrepancy that keeps more open than is missing, or null when all that is
 * kept open fits. An order line can be counted on several lines, one for each lot, so the lines of
 * one order line are judged together.
 */
export function findKeptOpenBeyondShortage(
  lines: readonly CountedLine[],
): { lineIndex: number; discrepancyIndex: number } | null {
  const missing = missingByOrderLine(lines);
  for (const [lineIndex, line] of lines.entries()) {
    for (const [discrepancyIndex, discrepancy] of line.discrepancies.entries()) {
      if (discrepancy.disposition !== keepOpenDisposition) {
        continue;
      }
      const stillMissing = (missing.get(line.purchaseOrderLineId) ?? new ExactDecimal(0)).minus(
        parseDecimal(discrepancy.quantityValue),
      );
      if (stillMissing.isNegative()) {
        return { lineIndex, discrepancyIndex };
      }
      missing.set(line.purchaseOrderLineId, stillMissing);
    }
  }
  return null;
}
