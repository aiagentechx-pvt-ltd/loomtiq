import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import type { ChipTone } from '@loomtiq/ui/form';
import { itemText } from './item-text';

/** How the dispensed total of a line stands to its limits, or why it has no such state. */
export type LineState = 'none' | 'under' | 'within' | 'over' | 'no_limits' | 'used_by_packing';

/** Whether nothing more can be dispensed against the line. */
export function isLineEnded(line: ProductionOrderLine, { status }: ProductionOrder): boolean {
  return line.finished !== null || status === 'completed' || status === 'closed';
}

/** Packing takes what the order itself made, and names it on no line, so nothing is ever dispensed here. */
export function takesOwnOutput(line: ProductionOrderLine, order: ProductionOrder): boolean {
  return (
    line.packedOutputNo !== null &&
    itemText(line.item, line.variant) === itemText(order.item, order.variant)
  );
}

/** The limits and the total are all in the base unit of the item. */
export function lineStateOf(line: ProductionOrderLine, order: ProductionOrder): LineState {
  if (takesOwnOutput(line, order)) {
    return 'used_by_packing';
  }
  const { lowerLimit, upperLimit } = line;
  const total = parseDecimal(line.dispensed.value);
  // A linked line has no limits: only the value of a lot gives its base quantity.
  const hasNoLimits = lowerLimit === null || upperLimit === null;
  if (total.isZero() && (hasNoLimits || !isLineEnded(line, order))) {
    return 'none';
  }
  if (hasNoLimits) {
    return 'no_limits';
  }
  if (total.lessThan(parseDecimal(lowerLimit.value))) {
    return 'under';
  }
  return total.greaterThan(parseDecimal(upperLimit.value)) ? 'over' : 'within';
}

/** Below the lower limit is a problem only once nothing more can be dispensed against the line. */
export function lineToneOf(state: LineState, isEnded: boolean): ChipTone {
  if (state === 'over' || (state === 'under' && isEnded)) {
    return 'warning';
  }
  return state === 'within' ? 'success' : 'neutral';
}
