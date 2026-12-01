import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  itemMasterLimits,
  itemRoundModes,
  masterPartyLimits,
  masterPartyRoles,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema master_data. Items, their variants and parties. */
export const masterData = moduleSchema('master_data');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function checkInList(column: SQL, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/**
 * An item shared by every branch. `base_unit_id` names `reference.unit_of_measure`.
 * It is a checked id, not a foreign key: a module's migration role has no
 * REFERENCES privilege on another module's schema. The write path (MD-T01b)
 * confirms the unit through `@loomtiq/reference` before it stores it.
 */
export const item = masterData.table(
  'item',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Owner: reference.unit_of_measure.id. Checked by the write path, not a foreign key. */
    baseUnitId: uuid('base_unit_id').notNull(),
    baseDecimals: integer('base_decimals').notNull(),
    roundMode: text('round_mode').notNull().default('half-up'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('item_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('item_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
    check(
      'item_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(itemMasterLimits.codeLength))}`,
    ),
    check(
      'item_name_len_chk',
      sql`char_length(btrim(${table.name})) between 1 and ${sql.raw(String(itemMasterLimits.nameLength))}`,
    ),
    check(
      'item_base_decimals_chk',
      sql`${table.baseDecimals} between 0 and ${sql.raw(String(itemMasterLimits.baseDecimalsMax))}`,
    ),
    check('item_round_mode_chk', checkInList(sql`${table.roundMode}`, itemRoundModes)),
  ],
);

/** A sellable or stockable form of one item (code, label, optional SKU and GTIN). */
export const itemVariant = masterData.table(
  'item_variant',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    sku: text('sku'),
    gtin: text('gtin'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('item_variant_tenant_id_uk').on(table.tenantId, table.id),
    unique('item_variant_tenant_item_id_uk').on(table.tenantId, table.itemId, table.id),
    foreignKey({
      name: 'item_variant_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [item.tenantId, item.id],
    }).onDelete('restrict'),
    uniqueIndex('item_variant_tenant_item_code_lower_uidx').on(
      table.tenantId,
      table.itemId,
      sql`lower(${table.code})`,
    ),
    uniqueIndex('item_variant_tenant_gtin_uidx')
      .on(table.tenantId, table.gtin)
      .where(sql`${table.gtin} is not null`),
    index('item_variant_tenant_sku_idx').on(table.tenantId, table.sku),
    check(
      'item_variant_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(itemMasterLimits.codeLength))}`,
    ),
    check(
      'item_variant_label_len_chk',
      sql`char_length(btrim(${table.label})) between 1 and ${sql.raw(String(itemMasterLimits.nameLength))}`,
    ),
    check(
      'item_variant_sku_len_chk',
      sql`${table.sku} is null or char_length(${table.sku}) between 1 and ${sql.raw(String(itemMasterLimits.skuLength))}`,
    ),
    check(
      'item_variant_gtin_chk',
      sql`${table.gtin} is null or ${table.gtin} ~ '^([0-9]{8}|[0-9]{12,14})$'`,
    ),
  ],
);

/**
 * A business partner shared by every branch. One role per party for now
 * (`supplier`); ADR-0025 plans separate role rows.
 */
export const party = masterData.table(
  'party',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('party_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('party_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
    check(
      'party_code_len_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(masterPartyLimits.codeLength))}`,
    ),
    check(
      'party_name_len_chk',
      sql`char_length(btrim(${table.name})) between 1 and ${sql.raw(String(masterPartyLimits.nameLength))}`,
    ),
    check('party_role_chk', checkInList(sql`${table.role}`, masterPartyRoles)),
  ],
);
