import type { ProductionOrderLine } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import type { ChipTone } from '@loomtiq/ui/form';

/** How the dispensed total of a line stands to its limits. */
export type LineState = 'none' | 'under' | 'within' | 'over' | 'not_comparable';

/** The limits and the total are all in the base unit of the item. */
export function lineStateOf({ dispensed, lowerLimit, upperLimit }: ProductionOrderLine): LineState {
  const total = parseDecimal(dispensed.value);
  if (total.isZero()) {
    return 'none';
  }
  if (lowerLimit === null || upperLimit === null) {
    return 'not_comparable';
  }
  if (total.lessThan(parseDecimal(lowerLimit.value))) {
    return 'under';
  }
  return total.greaterThan(parseDecimal(upperLimit.value)) ? 'over' : 'within';
}

/** A line below its lower limit is a problem only once nothing more is dispensed against it. */
export function lineToneOf(state: LineState, isFinished: boolean): ChipTone {
  if (state === 'over' || (state === 'under' && isFinished)) {
    return 'warning';
  }
  return state === 'within' ? 'success' : 'neutral';
}
