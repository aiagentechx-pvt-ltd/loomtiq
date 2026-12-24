import type { OutboundRecord, Quantity } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';

/** A quantity the external system cannot hold exactly. */
export interface UnitDecimalsProblem {
  readonly lineNumber: number;
  readonly quantity: Quantity;
  /** Null when the unit has no mapping. */
  readonly allowedDecimals: number | null;
}

function sameQuantity(left: Quantity, right: Quantity): boolean {
  return left.unit === right.unit && compareDecimal(left.value, right.value) === 0;
}

/**
 * The quantities of a record with more decimals than the mapping of their unit allows, or in a unit
 * without a mapping. Zeros at the end do not count, and nothing is ever rounded.
 */
export function checkRecordDecimals(
  record: OutboundRecord,
  decimalsOfUnit: ReadonlyMap<string, number>,
): UnitDecimalsProblem[] {
  return record.lines.flatMap(({ lineNumber, quantity, baseQuantity }) => {
    const quantities = sameQuantity(quantity, baseQuantity) ? [quantity] : [quantity, baseQuantity];
    return quantities.flatMap((checked) => {
      const allowedDecimals = decimalsOfUnit.get(checked.unit) ?? null;
      const fits =
        allowedDecimals !== null && parseDecimal(checked.value).decimalPlaces() <= allowedDecimals;
      return fits ? [] : [{ lineNumber, quantity: checked, allowedDecimals }];
    });
  });
}
