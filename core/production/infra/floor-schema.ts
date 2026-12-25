import { sql } from 'drizzle-orm';
import { check, foreignKey, index, text, unique, uuid } from 'drizzle-orm/pg-core';
import { inventoryCommandLimits, productionOrderLimitSides } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { inList, isUnitCode } from './column-checks';
import { productionOrderLine } from './order-schema';
import { production } from './schema';

/**
 * Append-only: a quantity consumed against one order line, in the item's base unit, and the stock
 * movement that posted it. A reversal is a row of its own that names the row it undoes, with a
 * positive quantity too: a line's total is its dispensings (`reverses_id` null) less its reversals.
 * That a reversal repeats the quantity and the stock of its dispensing, and undoes no other reversal,
 * is up to the command that reverses (#1514), not the database. The stock key, the lot and the
 * movement are checked ids of inventory, not foreign keys. Listed in `migration.json`, like the
 * deviations below.
 */
export const productionOrderDispensing = production.table(
  'production_order_dispensing',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    orderId: uuid('order_id').notNull(),
    orderLineId: uuid('order_line_id').notNull(),
    stockKeyId: uuid('stock_key_id').notNull(),
    /** Null for an item that is not tracked by lot. */
    lotId: uuid('lot_id'),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    movementId: uuid('movement_id').notNull(),
    /** The dispensing this row undoes. Null on a dispensing. */
    reversesId: uuid('reverses_id'),
    /** Kept as text, so a read shows the person without a lookup. */
    createdByName: text('created_by_name').notNull(),
  },
  (table) => [
    unique('production_order_dispensing_line_id_uk').on(
      table.tenantId,
      table.branchId,
      table.orderId,
      table.orderLineId,
      table.id,
    ),
    unique('production_order_dispensing_reverses_uk').on(table.tenantId, table.reversesId),
    foreignKey({
      name: 'production_order_dispensing_line_fk',
      columns: [table.tenantId, table.branchId, table.orderId, table.orderLineId],
      foreignColumns: [
        productionOrderLine.tenantId,
        productionOrderLine.branchId,
        productionOrderLine.orderId,
        productionOrderLine.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'production_order_dispensing_reverses_fk',
      columns: [table.tenantId, table.branchId, table.orderId, table.orderLineId, table.reversesId],
      foreignColumns: [table.tenantId, table.branchId, table.orderId, table.orderLineId, table.id],
    }).onDelete('restrict'),
    check('production_order_dispensing_quantity_chk', sql`${table.quantityValue} > 0`),
    check('production_order_dispensing_quantity_unit_chk', isUnitCode(sql`${table.quantityUnit}`)),
    check('production_order_dispensing_reverses_chk', sql`${table.reversesId} <> ${table.id}`),
  ],
);

/**
 * Append-only: a new lower or upper limit for one order line, accepted with a reason. The row
 * with the highest id of each side is in force: the id is made while the line is locked, and
 * `created_at` is not. `created_by` accepted it; the dispense command will refuse that person
 * (#1504), not the database.
 */
export const productionOrderDeviation = production.table(
  'production_order_deviation',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    orderId: uuid('order_id').notNull(),
    orderLineId: uuid('order_line_id').notNull(),
    side: text('side').notNull(),
    limitValue: quantityColumn('limit_value').notNull(),
    limitUnit: text('limit_unit').notNull(),
    reason: text('reason').notNull(),
    createdByName: text('created_by_name').notNull(),
  },
  (table) => [
    index('production_order_deviation_line_idx').on(
      table.tenantId,
      table.orderId,
      table.orderLineId,
    ),
    foreignKey({
      name: 'production_order_deviation_line_fk',
      columns: [table.tenantId, table.branchId, table.orderId, table.orderLineId],
      foreignColumns: [
        productionOrderLine.tenantId,
        productionOrderLine.branchId,
        productionOrderLine.orderId,
        productionOrderLine.id,
      ],
    }).onDelete('restrict'),
    check(
      'production_order_deviation_side_chk',
      inList(sql`${table.side}`, productionOrderLimitSides),
    ),
    check(
      'production_order_deviation_limit_chk',
      sql`${table.limitValue} > 0 or (${table.side} = 'lower' and ${table.limitValue} = 0)`,
    ),
    check('production_order_deviation_limit_unit_chk', isUnitCode(sql`${table.limitUnit}`)),
    check(
      'production_order_deviation_reason_chk',
      sql`char_length(${table.reason}) between 1 and ${sql.raw(String(inventoryCommandLimits.noteLength))}`,
    ),
  ],
);
