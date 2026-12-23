import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  dispatchLimits,
  dispatchStatuses,
  gateLimits,
  inventoryCommandLimits,
  inventoryReadLimits,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

/**
 * Postgres schema shipping: dispatches to customers and their gate-out.
 * Ids of other modules (stock key, item, place, handling unit, movement) are checked ids, not foreign keys.
 */
export const shipping = moduleSchema('shipping');

/** "dp-" and a lowercase UUID: what the QR on the pass holds. */
const PASS_CODE_PATTERN = '^dp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const UNIT_CODE_PATTERN = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;

/** The column holds 1 to `max` characters. */
const lengthBetween = (column: SQL, max: number) =>
  sql`char_length(${column}) between 1 and ${sql.raw(String(max))}`;

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function inList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/**
 * A customer dispatch. Made `ready` with its gate pass, and changes once: at gate-out it becomes
 * `shipped` and the movement ids are set, or it is cancelled before the gate and becomes `cancelled`.
 * The customer and vehicle details never change.
 */
export const dispatch = shipping.table(
  'dispatch',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    number: text('number').notNull(),
    status: text('status').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    customerName: text('customer_name').notNull(),
    customerReference: text('customer_reference').notNull(),
    destination: text('destination'),
    vehicleRef: text('vehicle_ref').notNull(),
    driverName: text('driver_name').notNull(),
    sealRef: text('seal_ref'),
    deliveryNoteRef: text('delivery_note_ref'),
    passNumber: text('pass_number').notNull(),
    /** What the QR holds. */
    passCode: text('pass_code').notNull(),
    /** Set at gate-out. Names are kept as text so the sheet shows them without a lookup. */
    shippedAt: timestamp('shipped_at', { withTimezone: true, mode: 'date' }),
    shippedById: uuid('shipped_by_id'),
    shippedByName: text('shipped_by_name'),
    /** The movement that took loose stock out; null when the dispatch has none. */
    shipMovementId: uuid('ship_movement_id'),
    /** The movement that took whole units out; null when the dispatch has none. */
    shipUnitsMovementId: uuid('ship_units_movement_id'),
  },
  (table) => [
    unique('dispatch_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('dispatch_tenant_number_uidx').on(table.tenantId, table.number),
    uniqueIndex('dispatch_tenant_pass_number_uidx').on(table.tenantId, table.passNumber),
    uniqueIndex('dispatch_tenant_pass_code_uidx').on(table.tenantId, table.passCode),
    index('dispatch_tenant_branch_status_idx').on(table.tenantId, table.branchId, table.status),
    check('dispatch_status_chk', inList(sql`${table.status}`, dispatchStatuses)),
    check('dispatch_pass_code_chk', sql`${table.passCode} ~ ${sql.raw(`'${PASS_CODE_PATTERN}'`)}`),
    check(
      'dispatch_customer_name_chk',
      lengthBetween(sql`${table.customerName}`, dispatchLimits.customerNameLength),
    ),
    check(
      'dispatch_customer_reference_chk',
      lengthBetween(sql`${table.customerReference}`, inventoryCommandLimits.referenceLength),
    ),
    check(
      'dispatch_destination_chk',
      sql`${table.destination} is null or ${lengthBetween(sql`${table.destination}`, dispatchLimits.destinationLength)}`,
    ),
    check(
      'dispatch_vehicle_ref_chk',
      lengthBetween(sql`${table.vehicleRef}`, gateLimits.vehicleRefLength),
    ),
    check(
      'dispatch_driver_name_chk',
      lengthBetween(sql`${table.driverName}`, gateLimits.driverNameLength),
    ),
    check(
      'dispatch_seal_ref_chk',
      sql`${table.sealRef} is null or ${lengthBetween(sql`${table.sealRef}`, inventoryCommandLimits.referenceLength)}`,
    ),
    check(
      'dispatch_delivery_note_ref_chk',
      sql`${table.deliveryNoteRef} is null or ${lengthBetween(sql`${table.deliveryNoteRef}`, inventoryCommandLimits.referenceLength)}`,
    ),
    check(
      'dispatch_shipped_chk',
      sql`(${table.status} = 'shipped' and ${table.shippedAt} is not null and ${table.shippedById} is not null and ${table.shippedByName} is not null and (${table.shipMovementId} is not null or ${table.shipUnitsMovementId} is not null)) or (${table.status} in ('ready', 'cancelled') and ${table.shippedAt} is null and ${table.shippedById} is null and ${table.shippedByName} is null and ${table.shipMovementId} is null and ${table.shipUnitsMovementId} is null)`,
    ),
  ],
);

/**
 * Append-only: one row per stock key shipped, as it was when the dispatch was made. The `unit_*`
 * columns are the unit that holds the key; the `named_unit_*` columns are the unit the clerk named
 * (an outer unit when the key sits in a unit inside it). Both are null for a loose line.
 * Listed in `migration.json` so the app role cannot update or delete it.
 */
export const dispatchLine = shipping.table(
  'dispatch_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    dispatchId: uuid('dispatch_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    stockKeyId: uuid('stock_key_id').notNull(),
    itemId: uuid('item_id').notNull(),
    placeId: uuid('place_id').notNull(),
    itemCode: text('item_code').notNull(),
    itemName: text('item_name').notNull(),
    placeCode: text('place_code').notNull(),
    /** Null for stock without a lot, and on lines made before this column. */
    lotCode: text('lot_code'),
    variantId: uuid('variant_id'),
    variantCode: text('variant_code'),
    variantLabel: text('variant_label'),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    unitId: uuid('unit_id'),
    unitCode: text('unit_code'),
    unitTypeKey: text('unit_type_key'),
    namedUnitId: uuid('named_unit_id'),
    namedUnitCode: text('named_unit_code'),
  },
  (table) => [
    unique('dispatch_line_number_uk').on(table.tenantId, table.dispatchId, table.lineNumber),
    unique('dispatch_line_stock_key_uk').on(table.tenantId, table.dispatchId, table.stockKeyId),
    index('dispatch_line_stock_key_idx').on(table.tenantId, table.stockKeyId),
    index('dispatch_line_named_unit_idx').on(table.tenantId, table.namedUnitId),
    foreignKey({
      name: 'dispatch_line_dispatch_fk',
      columns: [table.tenantId, table.branchId, table.dispatchId],
      foreignColumns: [dispatch.tenantId, dispatch.branchId, dispatch.id],
    }).onDelete('restrict'),
    check('dispatch_line_number_chk', sql`${table.lineNumber} >= 1`),
    check(
      'dispatch_line_lot_code_chk',
      sql`${table.lotCode} is null or ${lengthBetween(sql`${table.lotCode}`, inventoryCommandLimits.referenceLength)}`,
    ),
    check('dispatch_line_quantity_chk', sql`${table.quantityValue} > 0`),
    check(
      'dispatch_line_quantity_unit_chk',
      sql`${table.quantityUnit} ~ ${sql.raw(`'${UNIT_CODE_PATTERN}'`)}`,
    ),
    check(
      'dispatch_line_variant_chk',
      sql`(${table.variantId} is null) = (${table.variantCode} is null) and (${table.variantId} is null) = (${table.variantLabel} is null)`,
    ),
    check(
      'dispatch_line_unit_chk',
      sql`(${table.unitId} is null) = (${table.unitCode} is null) and (${table.unitId} is null) = (${table.unitTypeKey} is null)`,
    ),
    check(
      'dispatch_line_named_unit_chk',
      sql`(${table.namedUnitId} is null) = (${table.namedUnitCode} is null)`,
    ),
    check(
      'dispatch_line_named_unit_held_chk',
      sql`${table.namedUnitId} is null or ${table.unitId} is not null`,
    ),
  ],
);
