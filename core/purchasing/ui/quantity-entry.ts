import { inventoryReadLimits, type OpenOrderLine } from '@loomtiq/contracts';
import { parseDecimal, type ExactDecimalValue } from '@loomtiq/decimal';
import { unitSymbol } from '@loomtiq/ui/form';
import type { useMessages } from '@loomtiq/ui/shell';

type Messages = ReturnType<typeof useMessages>;

/** A unit as an entry checks it: its code, and the decimals the unit list allows. */
export interface EntryUnit {
  code: string;
  decimals: number;
}

/** The unit the order line is ordered in. */
export function lineUnitOf(line: Pick<OpenOrderLine, 'openQuantity' | 'unitDecimals'>): EntryUnit {
  return { code: line.openQuantity.unit, decimals: line.unitDecimals };
}

/** The typed text as an exact number, or null when it is not one. */
export function decimalOf(typed: string): ExactDecimalValue | null {
  try {
    return parseDecimal(typed.trim());
  } catch {
    // Text that is not a decimal is a mistake to show beside the box, not a failure.
    return null;
  }
}

/** The typed text as an exact number above zero, or null when it is not one. */
export function positiveDecimalOf(typed: string): ExactDecimalValue | null {
  const amount = decimalOf(typed);
  return amount?.gt(0) ? amount : null;
}

/** Why the amount has more digits than can be kept or than its unit allows, or null when it fits. */
export function unitLimitProblem(
  amount: ExactDecimalValue,
  unit: EntryUnit,
  t: Messages,
): string | null {
  const { integerDigits } = inventoryReadLimits;
  if (amount.abs().trunc().toFixed().length > integerDigits) {
    return t('purchasing.newExpectedReceipt.error.tooLarge', { max: integerDigits });
  }
  return amount.decimalPlaces() > unit.decimals
    ? t('purchasing.newExpectedReceipt.error.decimals', {
        unit: unitSymbol(unit.code),
        decimals: unit.decimals,
      })
    : null;
}

/** Why the typed quantity cannot be declared in the unit, or null when it can. */
export function quantityProblem(typed: string, unit: EntryUnit, t: Messages): string | null {
  const quantity = positiveDecimalOf(typed);
  return quantity === null
    ? t('purchasing.newExpectedReceipt.error.quantity')
    : unitLimitProblem(quantity, unit, t);
}
