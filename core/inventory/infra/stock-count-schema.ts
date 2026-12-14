import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { stockCountStates } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, inventory, itemCopy, location, stockKey } from './schema';

/**
 * A stock count of the places of one branch. Numbers are unique per tenant. The scope
 * (places, items, lines) is never changed once stored (ADR-0029 D2).
 * `posted_movement_ids` has no foreign key: a foreign key cannot cover array elements (Q23),
 * and the posting writes only ids it just created. A posted count may hold none.
 */
export const stockCount = inventory.table(
  'stock_count',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    number: text('number').notNull(),
    state: text('state').notNull(),
    blind: boolean('blind').notNull(),
    openedOn: date('opened_on', { mode: 'string' }).notNull(),
    frozenAt: timestamp('frozen_at', { withTimezone: true, mode: 'date' }).notNull(),
    openedByName: text('opened_by_name').notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
    finishedByName: text('finished_by_name'),
    postedOn: date('posted_on', { mode: 'string' }),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
    postedByName: text('posted_by_name'),
    postedMovementIds: uuid('posted_movement_ids').array().notNull().default([]),
    cancelReasonCode: text('cancel_reason_code'),
    note: text('note'),
  },
  (table) => [
    unique('stock_count_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('stock_count_tenant_number_uidx').on(table.tenantId, table.number),
    index('stock_count_tenant_branch_state_idx').on(table.tenantId, table.branchId, table.state),
    check('stock_count_state_chk', checkInList(sql`${table.state}`, stockCountStates)),
    check(
      'stock_count_cancel_reason_chk',
      sql`(${table.state} = 'cancelled') = (${table.cancelReasonCode} is not null)`,
    ),
    check(
      'stock_count_posted_chk',
      sql`(${table.state} = 'posted') = (${table.postedOn} is not null and ${table.postedAt} is not null and ${table.postedByName} is not null)`,
    ),
    check(
      'stock_count_posted_movements_chk',
      sql`${table.state} = 'posted' or cardinality(${table.postedMovementIds}) = 0`,
    ),
    check(
      'stock_count_finished_chk',
      sql`${table.state} not in ('review', 'posted') or ${table.finishedAt} is not null`,
    ),
    check('stock_count_note_chk', sql`${table.note} is null or char_length(${table.note}) <= 500`),
  ],
);

/**
 * A place in the scope of a count: named by the user, or included under a named one.
 * Rows are never deleted; the one change is `freezing` turning false when the count is
 * posted or cancelled. The partial index is what the freeze guard reads on every posting.
 */
export const stockCountLocation = inventory.table(
  'stock_count_location',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    stockCountId: uuid('stock_count_id').notNull(),
    locationId: uuid('location_id').notNull(),
    named: boolean('named').notNull(),
    freezing: boolean('freezing').notNull(),
  },
  (table) => [
    unique('stock_count_location_place_uk').on(
      table.tenantId,
      table.stockCountId,
      table.locationId,
    ),
    index('stock_count_location_freezing_idx')
      .on(table.tenantId, table.locationId)
      .where(sql`${table.freezing}`),
    foreignKey({
      name: 'stock_count_location_count_fk',
      columns: [table.tenantId, table.branchId, table.stockCountId],
      foreignColumns: [stockCount.tenantId, stockCount.branchId, stockCount.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_count_location_location_fk',
      columns: [table.tenantId, table.branchId, table.locationId],
      foreignColumns: [location.tenantId, location.branchId, location.id],
    }).onDelete('restrict'),
  ],
);

/** An item the count is limited to. Append-only; no rows means every item in the places. */
export const stockCountItem = inventory.table(
  'stock_count_item',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    stockCountId: uuid('stock_count_id').notNull(),
    itemId: uuid('item_id').notNull(),
  },
  (table) => [
    unique('stock_count_item_uk').on(table.tenantId, table.stockCountId, table.itemId),
    foreignKey({
      name: 'stock_count_item_count_fk',
      columns: [table.tenantId, table.branchId, table.stockCountId],
      foreignColumns: [stockCount.tenantId, stockCount.branchId, stockCount.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_count_item_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
  ],
);

/**
 * One stock key to count, with the on-hand quantity when the count opened (`expected_base`)
 * and, once counted, what was found. The six counted columns are all null or all set.
 * The ceiling on lines per count is checked when the count opens, not here.
 */
export const stockCountLine = inventory.table(
  'stock_count_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    stockCountId: uuid('stock_count_id').notNull(),
    lineNo: integer('line_no').notNull(),
    stockKeyId: uuid('stock_key_id').notNull(),
    expectedBase: quantityColumn('expected_base').notNull(),
    countedValue: quantityColumn('counted_value'),
    countedUnit: text('counted_unit'),
    countedBase: quantityColumn('counted_base'),
    countedById: uuid('counted_by_id'),
    countedByName: text('counted_by_name'),
    countedAt: timestamp('counted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    unique('stock_count_line_number_uk').on(
      table.tenantId,
      table.branchId,
      table.stockCountId,
      table.lineNo,
    ),
    unique('stock_count_line_stock_key_uk').on(
      table.tenantId,
      table.stockCountId,
      table.stockKeyId,
    ),
    foreignKey({
      name: 'stock_count_line_count_fk',
      columns: [table.tenantId, table.branchId, table.stockCountId],
      foreignColumns: [stockCount.tenantId, stockCount.branchId, stockCount.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_count_line_stock_key_fk',
      columns: [table.tenantId, table.stockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    check('stock_count_line_number_chk', sql`${table.lineNo} >= 1`),
    check('stock_count_line_expected_base_chk', sql`${table.expectedBase} > 0`),
    check(
      'stock_count_line_counted_chk',
      sql`(${table.countedValue} is null) = (${table.countedUnit} is null) and (${table.countedValue} is null) = (${table.countedBase} is null) and (${table.countedValue} is null) = (${table.countedById} is null) and (${table.countedValue} is null) = (${table.countedByName} is null) and (${table.countedValue} is null) = (${table.countedAt} is null) and (${table.countedValue} is null or (${table.countedValue} >= 0 and ${table.countedBase} >= 0))`,
    ),
  ],
);
