import { parseDecimal, type ExactDecimalValue } from '@loomtiq/decimal';
import { unitSymbol } from '@loomtiq/ui/form';
import type { useMessages } from '@loomtiq/ui/shell';

/** A unit as an entry checks it: its code, and the decimals the unit list allows. */
export interface EntryUnit {
  code: string;
  decimals: number;
}

/** The typed text as an exact number above zero, or null when it is not one. */
export function positiveDecimalOf(typed: string): ExactDecimalValue | null {
  try {
    const amount = parseDecimal(typed.trim());
    return amount.gt(0) ? amount : null;
  } catch {
    // Text that is not a decimal is a mistake to show beside the box, not a failure.
    return null;
  }
}

/** Why the typed quantity cannot be declared in the unit, or null when it can. */
export function quantityProblem(
  typed: string,
  unit: EntryUnit,
  t: ReturnType<typeof useMessages>,
): string | null {
  const quantity = positiveDecimalOf(typed);
  if (quantity === null) {
    return t('purchasing.newExpectedReceipt.error.quantity');
  }
  return quantity.decimalPlaces() > unit.decimals
    ? t('purchasing.newExpectedReceipt.error.decimals', {
        unit: unitSymbol(unit.code),
        decimals: unit.decimals,
      })
    : null;
}
