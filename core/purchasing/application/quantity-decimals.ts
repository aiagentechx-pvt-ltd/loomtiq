import { purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import { PurchasingRefusal, type RefusalDetail } from './errors';
import type { PurchasingPorts, UnitRecord } from './ports';

/** One line's quantity and the field that names it in a refusal. */
export interface QuantityToCheck {
  readonly field: string;
  readonly quantity: { readonly value: string; readonly unit: string };
}

/**
 * Whether one quantity breaks the unit-known or decimals rule; null when it passes. Callers look the
 * unit up once and pass the record (or undefined when missing).
 */
export function quantityUnitPrecisionIssue(
  quantity: { readonly value: string; readonly unit: string },
  unit: UnitRecord | undefined,
): 'unknown' | 'tooPrecise' | null {
  if (unit?.active !== true) return 'unknown';
  if (parseDecimal(quantity.value).decimalPlaces() > unit.decimals) return 'tooPrecise';
  return null;
}

/**
 * Refuses a save whose lines hold a unit that is not in the unit list, or a quantity with more
 * decimals than its unit allows. Nothing is rounded. The unit list is read once for all lines, and a
 * failed read is not caught, so the save fails instead of using a default precision. Gives the units
 * it read, so a caller needs no second read.
 */
export async function assertQuantityDecimals(
  ports: Pick<PurchasingPorts, 'lookupUnits'>,
  tx: AppDatabase,
  lines: readonly QuantityToCheck[],
): Promise<ReadonlyMap<string, UnitRecord>> {
  const unitCodes = [...new Set(lines.map((line) => line.quantity.unit))];
  const units = await ports.lookupUnits(tx, unitCodes);
  const unknownUnits: RefusalDetail[] = [];
  const tooPrecise: RefusalDetail[] = [];
  for (const { field, quantity } of lines) {
    const unit = units.get(quantity.unit);
    const kind = quantityUnitPrecisionIssue(quantity, unit);
    if (kind === 'unknown') {
      unknownUnits.push({ field, detail: quantity.unit });
    } else if (kind === 'tooPrecise' && unit !== undefined) {
      tooPrecise.push({
        field,
        detail: `${quantity.value} ${quantity.unit}, at most ${unit.decimals} decimals`,
      });
    }
  }
  if (unknownUnits.length > 0) {
    throw new PurchasingRefusal(purchasingCommandErrors.unitUnknown, unknownUnits);
  }
  if (tooPrecise.length > 0) {
    throw new PurchasingRefusal(purchasingCommandErrors.tooManyDecimals, tooPrecise);
  }
  return units;
}
