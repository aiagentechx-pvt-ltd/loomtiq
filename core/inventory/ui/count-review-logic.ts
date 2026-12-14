import type { StockCountReview } from '@loomtiq/contracts';
import { stockCountLimits } from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';

type ReviewLine = StockCountReview['lines'][number];

/** True when a shortage line cannot post until held stock is released (Q5). */
export function lineNeedsReleaseHeldStock(line: ReviewLine): boolean {
  if (line.variance === null || compareDecimal(line.variance.value, '0') >= 0) {
    return false;
  }
  const unreserved = subtractDecimal(line.expected.value, line.reserved.value);
  const shortage = subtractDecimal('0', line.variance.value);
  return compareDecimal(shortage, unreserved) > 0;
}

export function adjustmentBatchCount(varianceLineCount: number): number {
  if (varianceLineCount === 0) {
    return 0;
  }
  return Math.ceil(varianceLineCount / stockCountLimits.adjustmentLinesMax);
}
