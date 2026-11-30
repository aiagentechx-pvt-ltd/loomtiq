import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { itemMasterLimits, itemRoundModes, stockStatuses } from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import {
  locationTypes,
  virtualLocationTypes,
} from '../domain/location-type';
import { ownerKinds } from '../domain/stock-key';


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

/** Types that may appear at most once per branch (virtual sinks/sources and in-transit). */
const onePerBranchTypes = [...virtualLocationTypes, 'in_transit'] as const;

/**
 * A place where stock sits, owned by one branch. `branch_id` names `org.branch`
 * (checked id, not a foreign key). `path` is the codes from the root joined by `/`.
 */
export const location = inventory.table(
  'location',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    parentId: uuid('parent_id'),
    locationType: text('location_type').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    path: text('path').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('location_tenant_id_uk').on(table.tenantId, table.id),
    unique('location_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    foreignKey({
      name: 'location_parent_fk',
      columns: [table.tenantId, table.branchId, table.parentId],
      foreignColumns: [table.tenantId, table.branchId, table.id],
    }).onDelete('restrict'),
    uniqueIndex('location_tenant_branch_path_lower_uidx').on(
      table.tenantId,
      table.branchId,
      sql`lower(${table.path})`,
    ),
    index('location_tenant_branch_parent_idx').on(
      table.tenantId,
      table.branchId,
      table.parentId,
    ),
    uniqueIndex('location_one_per_branch_type_uidx')
      .on(table.tenantId, table.branchId, table.locationType)
      .where(checkInList(sql`${table.locationType}`, onePerBranchTypes)),
    check('location_type_chk', checkInList(sql`${table.locationType}`, locationTypes)),
    check(
      'location_code_chk',
      sql`${table.code} ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$' and char_length(${table.code}) between 1 and 40`,
    ),
    check('location_name_chk', sql`char_length(btrim(${table.name})) between 1 and 200`),
    check('location_path_len_chk', sql`char_length(${table.path}) between 1 and 400`),
  ],
);

/**
 * One stored combination where stock is held. Lot, serial, handling unit and
 * segment columns are nullable for now; their foreign keys arrive with those tables.
 */
export const stockKey = inventory.table(
  'stock_key',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    itemId: uuid('item_id').notNull(),
    variantId: uuid('variant_id'),
    locationId: uuid('location_id').notNull(),
    /** FK arrives with the lot table (M2). */
    lotId: uuid('lot_id'),
    /** FK arrives with the serial table (M2). */
    serialId: uuid('serial_id'),
    /** FK arrives with the handling-unit table (M2). */
    handlingUnitId: uuid('handling_unit_id'),
    /** FK arrives with the segment table. */
    segmentId: uuid('segment_id'),
    status: text('status').notNull(),
    statusReason: text('status_reason'),
    ownerKind: text('owner_kind').notNull().default('own'),
    /** Checked id to the party master; present when owner_kind is not own. */
    ownerPartyId: uuid('owner_party_id'),
  },
  (table) => [
    unique('stock_key_tenant_id_uk').on(table.tenantId, table.id),
    unique('stock_key_tenant_id_branch_id_uk').on(table.tenantId, table.id, table.branchId),
    unique('stock_key_identity_uk')
      .on(
        table.tenantId,
        table.branchId,
        table.itemId,
        table.variantId,
        table.locationId,
        table.lotId,
        table.serialId,
        table.handlingUnitId,
        table.status,
        table.statusReason,
        table.ownerKind,
        table.ownerPartyId,
        table.segmentId,
      )
      .nullsNotDistinct(),
    index('stock_key_item_variant_idx').on(table.tenantId, table.itemId, table.variantId),
    index('stock_key_location_idx').on(table.tenantId, table.locationId),
    foreignKey({
      name: 'stock_key_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_key_variant_fk',
      columns: [table.tenantId, table.itemId, table.variantId],
      foreignColumns: [itemVariantCopy.tenantId, itemVariantCopy.itemId, itemVariantCopy.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_key_location_fk',
      columns: [table.tenantId, table.branchId, table.locationId],
      foreignColumns: [location.tenantId, location.branchId, location.id],
    }).onDelete('restrict'),
    check('stock_key_status_chk', checkInList(sql`${table.status}`, stockStatuses)),
    check(
      'stock_key_status_reason_chk',
      sql`${table.statusReason} is null or ${table.statusReason} ~ '^[a-z0-9_]{1,40}$'`,
    ),
    check('stock_key_owner_kind_chk', checkInList(sql`${table.ownerKind}`, ownerKinds)),
    check(
      'stock_key_owner_party_chk',
      sql`(${table.ownerKind} = 'own' and ${table.ownerPartyId} is null) or (${table.ownerKind} <> 'own' and ${table.ownerPartyId} is not null)`,
    ),
  ],
);

/**
 * Stored on-hand and reserved quantities at a stock key, in the item's base unit.
 * Only the posting writes rows; stripes default to 0 until INV-T04.
 */
export const balance = inventory.table(
  'balance',
  {
    ...standardColumns(),
    ...branchScopeColumns(),
    stockKeyId: uuid('stock_key_id').notNull(),
    stripe: integer('stripe').notNull().default(0),
    qtyBase: quantityColumn('qty_base').notNull().default('0'),
    reservedBase: quantityColumn('reserved_base').notNull().default('0'),
  },
  (table) => [
    primaryKey({
      name: 'balance_pk',
      columns: [table.tenantId, table.stockKeyId, table.stripe],
    }),
    foreignKey({
      name: 'balance_stock_key_fk',
      columns: [table.tenantId, table.stockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    check('balance_stripe_chk', sql`${table.stripe} >= 0`),
    check('balance_reserved_base_chk', sql`${table.reservedBase} >= 0`),
  ],
);
