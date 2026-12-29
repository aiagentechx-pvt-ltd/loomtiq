import { addDecimal, parseDecimal } from '@loomtiq/decimal';
import type { ReceivingLineState } from './receiving-line';

/** What names a row of the receiving page: its order line, and the lot when there are several. */
export function rowKeyOf(
  line: Pick<ReceivingLineState, 'purchaseOrderLineId' | 'lotPosition'>,
): string {
  const { purchaseOrderLineId, lotPosition } = line;
  return lotPosition === null ? purchaseOrderLineId : `${purchaseOrderLineId}:${lotPosition}`;
}

/** The lines that count this order line, one for each lot. */
export function lotsOfOrderLine<Line extends { purchaseOrderLineId: string }>(
  lines: readonly Line[],
  purchaseOrderLineId: string,
): Line[] {
  return lines.filter((line) => line.purchaseOrderLineId === purchaseOrderLineId);
}

/** The order lines that these lines count, each once, in line order. */
export function orderLineIdsOf(lines: readonly { purchaseOrderLineId: string }[]): string[] {
  return [...new Set(lines.map((line) => line.purchaseOrderLineId))];
}

/** Whether what is typed is an exact number already. */
export function isNumber(typed: string): boolean {
  try {
    parseDecimal(typed);
    return true;
  } catch {
    // What is typed so far is not a number yet. The caller keeps it as typed.
    return false;
  }
}

/**
 * The counts of an order line's lots added up; an empty one is left out. One count comes back as
 * typed. So does the first one that is not a number yet, because no sum can be made with it.
 */
export function sumOfCounts(countedValues: readonly string[]): string {
  const counts = countedValues.map((value) => value.trim()).filter((value) => value !== '');
  const unfinished = counts.find((value) => !isNumber(value));
  if (unfinished !== undefined) return unfinished;
  return counts.length === 0 ? '' : counts.reduce(addDecimal);
}

/** What is counted of an order line, over all its lots. */
export function countedOfOrderLine(
  lines: readonly Pick<ReceivingLineState, 'purchaseOrderLineId' | 'countedValue'>[],
  purchaseOrderLineId: string,
): string {
  return sumOfCounts(
    lotsOfOrderLine(lines, purchaseOrderLineId).map(({ countedValue }) => countedValue),
  );
}
