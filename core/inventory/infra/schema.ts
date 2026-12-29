import { sql, type SQL } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  inventoryCommandLimits,
  itemMasterLimits,
  itemRoundModes,
  lifeSpanUnits,
  stockStatuses,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { inventory } from './inventory-pg';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { locationTypes, virtualLocationTypes } from '../domain/location-type';
import { expirySources } from '../domain/lot-expiry';
import { ownerKinds } from '../domain/stock-key';
import { handlingUnit } from './handling-unit-schema';
import { checkInList } from './schema-checks';

export { inventory } from './inventory-pg';
export { checkInList } from './schema-checks';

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
    /** The pack's code of the item's class. Null: no class, or not saved since the column was added. */
    itemClass: text('item_class'),
    active: boolean('active').notNull(),
  },
  (table) => [
    unique('item_copy_tenant_id_uk').on(table.tenantId, table.id),
    check(
      'item_copy_base_decimals_chk',
      sql`${table.baseDecimals} between 0 and ${sql.raw(String(itemMasterLimits.baseDecimalsMax))}`,
    ),
    check('item_copy_round_mode_chk', checkInList(sql`${table.roundMode}`, itemRoundModes)),
    // The same form as on master data's item, so a class it stores is never refused here.
    check(
      'item_copy_item_class_chk',
      sql`${table.itemClass} is null or ${table.itemClass} ~ '^[a-z0-9][a-z0-9_]{0,${sql.raw(String(itemMasterLimits.codeLength - 1))}}$'`,
    ),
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
    index('item_variant_copy_tenant_gtin_idx').on(table.tenantId, table.gtin),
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
    /** Lower-cased path the database keeps; scans match it because row-level security will not use an index on `lower(path)`. */
    pathFolded: text('path_folded').generatedAlwaysAs((): SQL => sql`lower(${location.path})`),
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
    index('location_tenant_path_folded_idx').on(table.tenantId, table.pathFolded),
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
    /** Lower-cased code the database keeps; scans match it because row-level security will not use an index on `lower(code)`. */
    codeFolded: text('code_folded').generatedAlwaysAs((): SQL => sql`lower(${lot.code})`),
    /** Checked id of who made or numbered the lot. No foreign key. */
    originPartyId: uuid('origin_party_id'),
    originLotCode: text('origin_lot_code'),
    manufactureDate: date('manufacture_date', { mode: 'string' }),
    expiryDate: date('expiry_date', { mode: 'string' }),
    retestDate: date('retest_date', { mode: 'string' }),
    /** Where the expiry date came from. Null when the lot has no expiry date, or is older than this column. */
    expirySource: text('expiry_source'),
  },
  (table) => [
    unique('lot_tenant_id_uk').on(table.tenantId, table.id),
    unique('lot_tenant_item_id_uk').on(table.tenantId, table.itemId, table.id),
    unique('lot_tenant_item_code_uk').on(table.tenantId, table.itemId, table.code),
    index('lot_tenant_code_folded_idx').on(table.tenantId, table.codeFolded),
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
    check('lot_expiry_source_chk', checkInList(sql`${table.expirySource}`, expirySources)),
  ],
);

/** Keys without a handling unit cost nothing: every posting that names a unit reads its keys here. */
function stockKeyHandlingUnitIndex(tenantId: AnyPgColumn, handlingUnitId: AnyPgColumn) {
  return index('stock_key_tenant_handling_unit_idx')
    .on(tenantId, handlingUnitId)
    .where(sql`${handlingUnitId} is not null`);
}

/**
 * One stored combination where stock is held. A lot id, when set, is a foreign
 * key to that item's lot. A handling unit id is a foreign key to that tenant's
 * handling unit. Serial and segment stay nullable until their foreign keys arrive.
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
    /** This tenant's handling unit (`stock_key_handling_unit_fk`). */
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
    index('stock_key_tenant_lot_idx').on(table.tenantId, table.lotId),
    stockKeyHandlingUnitIndex(table.tenantId, table.handlingUnitId),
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
    foreignKey({
      name: 'stock_key_handling_unit_fk',
      columns: [table.tenantId, table.handlingUnitId],
      foreignColumns: [handlingUnit.tenantId, handlingUnit.id],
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
 * CHECK that a life span has both its amount, above zero, and a known unit, or neither.
 * The `is not null` tests are needed: a CHECK that comes to null passes, so half a span would be stored.
 */
function checkLifeSpan(amount: SQL, unit: SQL): SQL {
  return sql`(${amount} is null and ${unit} is null) or (${amount} is not null and ${unit} is not null and ${amount} > 0 and ${checkInList(unit, lifeSpanUnits)})`;
}

/**
 * Tracking policy for one item (ADR-0028). Inspection and the tracking dimensions.
 * An expiry date can be required only when the item is tracked by lot. The same
 * holds for the shelf life and the two minimums (ADR-0038).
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
    shelfLifeAmount: integer('shelf_life_amount'),
    shelfLifeUnit: text('shelf_life_unit'),
    receiptMinLifeAmount: integer('receipt_min_life_amount'),
    receiptMinLifeUnit: text('receipt_min_life_unit'),
    dispatchMinLifeAmount: integer('dispatch_min_life_amount'),
    dispatchMinLifeUnit: text('dispatch_min_life_unit'),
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
    check(
      'tracking_policy_shelf_life_chk',
      checkLifeSpan(sql`${table.shelfLifeAmount}`, sql`${table.shelfLifeUnit}`),
    ),
    check(
      'tracking_policy_receipt_min_life_chk',
      checkLifeSpan(sql`${table.receiptMinLifeAmount}`, sql`${table.receiptMinLifeUnit}`),
    ),
    check(
      'tracking_policy_dispatch_min_life_chk',
      checkLifeSpan(sql`${table.dispatchMinLifeAmount}`, sql`${table.dispatchMinLifeUnit}`),
    ),
    check(
      'tracking_policy_life_needs_lot_chk',
      sql`${table.lotTracked} = true or (${table.shelfLifeAmount} is null and ${table.receiptMinLifeAmount} is null and ${table.dispatchMinLifeAmount} is null)`,
    ),
  ],
);

export { movement, movementLine } from './movement-schema';
