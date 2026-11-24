import { sql } from 'drizzle-orm';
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
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';

/** Postgres schema reference: the global master, places, units and per-item conversions. */
export const reference = moduleSchema('reference');

/**
 * A named list of values (the old GCM type), such as the warehouse types. A list is added by a
 * migration or a pack, never by an administrator.
 */
export const globalList = reference.table(
  'global_list',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Every value of the list carries a group letter, unique in the list. */
    requiresGroup: boolean('requires_group').notNull().default(false),
  },
  (table) => [
    unique('global_list_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('global_list_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
  ],
);

export const globalValue = reference.table(
  'global_value',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    listId: uuid('list_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Display order. Not unique: the standard lists repeat 8. */
    sequence: integer('sequence').notNull().default(0),
    remarks: text('remarks'),
    /** The group letter (old GRP). Not derivable from the code, so it is stored. Never changes. */
    groupCode: text('group_code'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    foreignKey({
      name: 'global_value_list_fk',
      columns: [table.tenantId, table.listId],
      foreignColumns: [globalList.tenantId, globalList.id],
    }).onDelete('restrict'),
    uniqueIndex('global_value_list_code_lower_uidx').on(
      table.tenantId,
      table.listId,
      sql`lower(${table.code})`,
    ),
    uniqueIndex('global_value_list_group_uidx')
      .on(table.tenantId, table.listId, table.groupCode)
      .where(sql`${table.groupCode} is not null`),
    index('global_value_list_order_idx').on(table.tenantId, table.listId, table.sequence),
    check(
      'global_value_group_chk',
      sql`${table.groupCode} is null or ${table.groupCode} ~ '^[A-Z]$'`,
    ),
  ],
);

/**
 * The levels of a country, in order. This is country-pack data (technical plan D32): the pack
 * loads it, and module code reads it and never names a level.
 */
export const placeLevel = reference.table(
  'place_level',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    countryCode: text('country_code').notNull(),
    key: text('key').notNull(),
    /** 0 is the country itself. */
    depth: integer('depth').notNull(),
    name: text('name').notNull(),
    /** The place type letter (S, D, T, Z), when the pack has one. */
    placeType: text('place_type'),
  },
  (table) => [
    unique('place_level_tenant_country_key_uk').on(table.tenantId, table.countryCode, table.key),
    unique('place_level_tenant_country_depth_uk').on(
      table.tenantId,
      table.countryCode,
      table.depth,
    ),
    check('place_level_depth_chk', sql`${table.depth} >= 0`),
  ],
);

/**
 * A place has a level and a parent. A country has no parent, and every other place sits exactly
 * one level below its parent (checked by the write, against `place_level`).
 */
export const place = reference.table(
  'place',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    countryCode: text('country_code').notNull(),
    level: text('level').notNull(),
    parentId: uuid('parent_id'),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('place_tenant_id_uk').on(table.tenantId, table.id),
    foreignKey({
      name: 'place_parent_fk',
      columns: [table.tenantId, table.parentId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'place_level_fk',
      columns: [table.tenantId, table.countryCode, table.level],
      foreignColumns: [placeLevel.tenantId, placeLevel.countryCode, placeLevel.key],
    }).onDelete('restrict'),
    // One code per parent, ignoring case. A country (no parent) is unique among countries.
    uniqueIndex('place_tenant_parent_code_lower_uidx').on(
      table.tenantId,
      sql`coalesce(${table.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      sql`lower(${table.code})`,
    ),
    index('place_tenant_parent_name_idx').on(table.tenantId, table.parentId, table.name),
  ],
);

/** A tenant's own unit, mapped to one standard code from `@loomtiq/quantity`. */
export const unitOfMeasure = reference.table(
  'unit_of_measure',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** UN/ECE Recommendation 20 code. Never changes. */
    standardCode: text('standard_code').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('unit_of_measure_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('unit_of_measure_tenant_code_lower_uidx').on(
      table.tenantId,
      sql`lower(${table.code})`,
    ),
    check('unit_of_measure_code_len_chk', sql`char_length(${table.code}) between 1 and 5`),
  ],
);

/**
 * How many `to` units make one `from` unit, for one item. `item_id` is an opaque UUID with no
 * foreign key: the item master arrives later and adds its own check.
 */
export const unitConversion = reference.table(
  'unit_conversion',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    itemId: uuid('item_id').notNull(),
    fromUnitId: uuid('from_unit_id').notNull(),
    toUnitId: uuid('to_unit_id').notNull(),
    factor: quantityColumn('factor').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    foreignKey({
      name: 'unit_conversion_from_fk',
      columns: [table.tenantId, table.fromUnitId],
      foreignColumns: [unitOfMeasure.tenantId, unitOfMeasure.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'unit_conversion_to_fk',
      columns: [table.tenantId, table.toUnitId],
      foreignColumns: [unitOfMeasure.tenantId, unitOfMeasure.id],
    }).onDelete('restrict'),
    // One conversion per item and unordered pair of units.
    uniqueIndex('unit_conversion_pair_uidx').on(
      table.tenantId,
      table.itemId,
      sql`least(${table.fromUnitId}, ${table.toUnitId})`,
      sql`greatest(${table.fromUnitId}, ${table.toUnitId})`,
    ),
    index('unit_conversion_tenant_item_idx').on(table.tenantId, table.itemId),
    check('unit_conversion_distinct_chk', sql`${table.fromUnitId} <> ${table.toUnitId}`),
    check('unit_conversion_factor_chk', sql`${table.factor} > 0`),
  ],
);
