import { numeric, uuid } from 'drizzle-orm/pg-core';
import { MEASURED_PRECISION, MEASURED_SCALE, QUANTITY_PRECISION, QUANTITY_SCALE } from './quantity';

/**
 * Drizzle column builders for quantities, catch weight and readings
 * (technical plan D14, ADR-0014). Server only.
 *
 * Every numeric column is in string mode, so values come back as exact decimal
 * strings. Never use `mode: 'number'` or a float column. Pass the strings to
 * `@loomtiq/quantity` with their unit.
 */

/** NUMERIC(20,6) quantity. */
export function quantityColumn(name: string) {
  return numeric(name, { precision: QUANTITY_PRECISION, scale: QUANTITY_SCALE, mode: 'string' });
}

/** NUMERIC(12,3) measured value, such as a quality reading. */
export function measuredValueColumn(name: string) {
  return numeric(name, { precision: MEASURED_PRECISION, scale: MEASURED_SCALE, mode: 'string' });
}

type QuantityColumn = ReturnType<typeof quantityColumn>;

/** `lineTotal` becomes `line_total`. */
function columnPrefix(prefix: string, helper: string): string {
  if (!/^[a-z][A-Za-z0-9]*$/.test(prefix)) {
    throw new Error(
      `${helper} prefix must be a lower camelCase identifier such as "txn" or "lineTotal", received "${prefix}".`,
    );
  }
  return prefix.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export type QuantityColumns<P extends string> = { [K in `${P}Qty`]: QuantityColumn } & {
  [K in `${P}UomId`]: ReturnType<typeof uuid>;
} & { [K in `${P}BaseQty`]: QuantityColumn };

/**
 * A quantity in the entered unit, the unit's id in the tenant's unit master,
 * and the same quantity in the item's main unit so stock rolls up in one unit
 * (technical plan D14). `prefix` `ordered` yields `orderedQty`, `orderedUomId`
 * and `orderedBaseQty`.
 */
export function quantityColumns<P extends string>(prefix: P): QuantityColumns<P> {
  const snake = columnPrefix(prefix, 'quantityColumns');
  return {
    [`${prefix}Qty`]: quantityColumn(`${snake}_qty`).notNull(),
    [`${prefix}UomId`]: uuid(`${snake}_uom_id`).notNull(),
    [`${prefix}BaseQty`]: quantityColumn(`${snake}_base_qty`).notNull(),
  } as QuantityColumns<P>;
}

export type CatchWeightColumns<P extends string> = { [K in `${P}Count`]: QuantityColumn } & {
  [K in `${P}Weight`]: QuantityColumn;
};

/**
 * The catch-weight pair: a count and a weight stored together, neither
 * derived from the other (technical plan D14). `prefix` `received` yields
 * `receivedCount` and `receivedWeight`.
 */
export function catchWeightColumns<P extends string>(prefix: P): CatchWeightColumns<P> {
  const snake = columnPrefix(prefix, 'catchWeightColumns');
  return {
    [`${prefix}Count`]: quantityColumn(`${snake}_count`).notNull(),
    [`${prefix}Weight`]: quantityColumn(`${snake}_weight`).notNull(),
  } as CatchWeightColumns<P>;
}
