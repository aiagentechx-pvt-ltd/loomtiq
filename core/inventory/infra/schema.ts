import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  inventoryCommandLimits,
  itemMasterLimits,
  itemRoundModes,
  stockStatuses,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { locationTypes, virtualLocationTypes } from '../domain/location-type';
import { coreMovementTypes } from '../domain/movement-type';
import { ownerKinds } from '../domain/stock-key';

const conversionTiers = ['same', 'standard', 'item'] as const;
const movementTypeKeys = coreMovementTypes.map((type) => type.key);

/**
 * NUMERIC(28,12) conversion factor as an exact decimal string.
 * `@loomtiq/quantity/columns` has no factor helper yet.
 */
function conversionFactorColumn(name: string) {
  return numeric(name, { precision: 28, scale: 12, mode: 'string' });
}

/** Postgres schema inventory. Stock and the master-data copies stock joins. */
export const inventory = moduleSchema('inventory');

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
export function checkInList(column: SQL, values: readonly string[]): SQL {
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
    index('location_tenant_branch_parent_idx').on(table.tenantId, table.branchId, table.parentId),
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
 * A lot of one item. The code is unique for that item in the tenant, so two
 * origins that share a code are still one lot. `origin_party_id` is a checked
 * id with no foreign key.
 */
export const lot = inventory.table(
  'lot',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    code: text('code').notNull(),
    /** Checked id of who made or numbered the lot. No foreign key. */
    originPartyId: uuid('origin_party_id'),
    originLotCode: text('origin_lot_code'),
    manufactureDate: date('manufacture_date', { mode: 'string' }),
    expiryDate: date('expiry_date', { mode: 'string' }),
    retestDate: date('retest_date', { mode: 'string' }),
  },
  (table) => [
    unique('lot_tenant_id_uk').on(table.tenantId, table.id),
    unique('lot_tenant_item_id_uk').on(table.tenantId, table.itemId, table.id),
    unique('lot_tenant_item_code_uk').on(table.tenantId, table.itemId, table.code),
    foreignKey({
      name: 'lot_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
    check(
      'lot_code_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(inventoryCommandLimits.referenceLength))}`,
    ),
    check(
      'lot_origin_lot_code_chk',
      sql`${table.originLotCode} is null or char_length(${table.originLotCode}) between 1 and ${sql.raw(String(inventoryCommandLimits.referenceLength))}`,
    ),
    check(
      'lot_manufacture_expiry_chk',
      sql`${table.manufactureDate} is null or ${table.expiryDate} is null or ${table.manufactureDate} <= ${table.expiryDate}`,
    ),
  ],
);

/**
 * One stored combination where stock is held. A lot id, when set, is a foreign
 * key to that item's lot. Serial, handling unit and segment stay nullable until
 * their foreign keys arrive.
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
    /** This item's lot (`stock_key_lot_fk`). Null when the key carries no lot. */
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
    foreignKey({
      name: 'stock_key_lot_fk',
      columns: [table.tenantId, table.itemId, table.lotId],
      foreignColumns: [lot.tenantId, lot.itemId, lot.id],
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

/**
 * One posted stock change. Append-only: the application role inserts, never
 * updates or deletes. At most one reversal points at a given movement.
 */
export const movement = inventory.table(
  'movement',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    movementType: text('movement_type').notNull(),
    commandId: uuid('command_id').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }).notNull(),
    sourceDocumentType: text('source_document_type'),
    sourceDocumentId: uuid('source_document_id'),
    sourceDocumentCode: text('source_document_code'),
    reasonCode: text('reason_code'),
    note: text('note'),
    /** Owner: quality.disposition.id. Checked by the posting path. */
    dispositionId: uuid('disposition_id'),
    postedByName: text('posted_by_name').notNull(),
    reversalOf: uuid('reversal_of'),
  },
  (table) => [
    unique('movement_tenant_id_uk').on(table.tenantId, table.id),
    unique('movement_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('movement_tenant_command_id_uk').on(table.tenantId, table.commandId),
    index('movement_tenant_branch_posted_at_idx').on(
      table.tenantId,
      table.branchId,
      table.postedAt,
    ),
    uniqueIndex('movement_reversal_once_uidx')
      .on(table.tenantId, table.branchId, table.reversalOf)
      .where(sql`${table.reversalOf} is not null`),
    foreignKey({
      name: 'movement_reversal_of_fk',
      columns: [table.tenantId, table.branchId, table.reversalOf],
      foreignColumns: [table.tenantId, table.branchId, table.id],
    }).onDelete('restrict'),
    check('movement_type_chk', checkInList(sql`${table.movementType}`, movementTypeKeys)),
  ],
);

/**
 * One positive quantity moving from a from key to a to key. Append-only with
 * its movement. A virtual location may hold a stock key but never a balance.
 */
export const movementLine = inventory.table(
  'movement_line',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    movementId: uuid('movement_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    fromStockKeyId: uuid('from_stock_key_id').notNull(),
    toStockKeyId: uuid('to_stock_key_id').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    baseQuantity: quantityColumn('base_quantity').notNull(),
    conversionTier: text('conversion_tier').notNull(),
    conversionFactor: conversionFactorColumn('conversion_factor').notNull(),
  },
  (table) => [
    unique('movement_line_tenant_id_uk').on(table.tenantId, table.id),
    unique('movement_line_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('movement_line_number_uk').on(
      table.tenantId,
      table.branchId,
      table.movementId,
      table.lineNumber,
    ),
    index('movement_line_to_stock_key_idx').on(table.tenantId, table.toStockKeyId),
    index('movement_line_from_stock_key_idx').on(table.tenantId, table.fromStockKeyId),
    foreignKey({
      name: 'movement_line_movement_fk',
      columns: [table.tenantId, table.branchId, table.movementId],
      foreignColumns: [movement.tenantId, movement.branchId, movement.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'movement_line_from_stock_key_fk',
      columns: [table.tenantId, table.fromStockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'movement_line_to_stock_key_fk',
      columns: [table.tenantId, table.toStockKeyId, table.branchId],
      foreignColumns: [stockKey.tenantId, stockKey.id, stockKey.branchId],
    }).onDelete('restrict'),
    check('movement_line_number_chk', sql`${table.lineNumber} >= 1`),
    check('movement_line_keys_differ_chk', sql`${table.fromStockKeyId} <> ${table.toStockKeyId}`),
    check('movement_line_quantity_value_chk', sql`${table.quantityValue} > 0`),
    check('movement_line_base_quantity_chk', sql`${table.baseQuantity} > 0`),
    check(
      'movement_line_conversion_tier_chk',
      checkInList(sql`${table.conversionTier}`, conversionTiers),
    ),
    check('movement_line_conversion_factor_chk', sql`${table.conversionFactor} > 0`),
  ],
);

/**
 * Tracking policy for one item (ADR-0028). Inspection and the tracking dimensions.
 * An expiry date can be required only when the item is tracked by lot.
 * The standard `version` is the row version.
 */
export const trackingPolicy = inventory.table(
  'tracking_policy',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    inspectionRequired: boolean('inspection_required').notNull().default(false),
    lotTracked: boolean('lot_tracked').notNull().default(false),
    expiryRequired: boolean('expiry_required').notNull().default(false),
    handlingUnitTracked: boolean('handling_unit_tracked').notNull().default(false),
  },
  (table) => [
    unique('tracking_policy_tenant_id_uk').on(table.tenantId, table.id),
    unique('tracking_policy_tenant_item_id_uk').on(table.tenantId, table.itemId),
    foreignKey({
      name: 'tracking_policy_item_fk',
      columns: [table.tenantId, table.itemId],
      foreignColumns: [itemCopy.tenantId, itemCopy.id],
    }).onDelete('restrict'),
    check(
      'tracking_policy_expiry_needs_lot_chk',
      sql`${table.expiryRequired} = false or ${table.lotTracked} = true`,
    ),
  ],
);
