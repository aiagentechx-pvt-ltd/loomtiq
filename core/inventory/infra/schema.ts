import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema inventory. Stock and the master-data copies stock joins. */
export const inventory = moduleSchema('inventory');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/**
 * Inventory's read-only copy of a master-data item. The id is master-data's item id.
 * `base_unit_id` names `reference.unit_of_measure` (checked id, not a foreign key).
 */
export const itemCopy = inventory.table(
  'item_copy',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Owner: reference.unit_of_measure.id. Checked by master-data's write path. */
    baseUnitId: uuid('base_unit_id').notNull(),
    baseDecimals: integer('base_decimals').notNull(),
    roundMode: text('round_mode').notNull(),
    active: boolean('active').notNull(),
  },
  (table) => [
    unique('item_copy_tenant_id_uk').on(table.tenantId, table.id),
    check(
      'item_copy_base_decimals_chk',
      sql`${table.baseDecimals} between 0 and ${sql.raw(String(itemMasterLimits.baseDecimalsMax))}`,
    ),
    check('item_copy_round_mode_chk', checkInList(sql`${table.roundMode}`, itemRoundModes)),
  ],
);

/** Inventory's read-only copy of a master-data item variant. The id is master-data's variant id. */
export const itemVariantCopy = inventory.table(
  'item_variant_copy',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    sku: text('sku'),
    gtin: text('gtin'),
    active: boolean('active').notNull(),
  },
  (table) => [
    unique('item_variant_copy_tenant_id_uk').on(table.tenantId, table.id),
    unique('item_variant_copy_tenant_item_id_uk').on(table.tenantId, table.itemId, table.id),
    foreignKey({
      name: 'item_variant_copy_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
  ],
);
