import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  jsonb,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import type { LegalCompany } from '@loomtiq/contracts';

/** Postgres schema org. The branch's company is only org.branch.company_id. */
export const org = moduleSchema('org');

/**
 * One client organisation (Corporate) per tenant. Companies belong to it by
 * sharing `tenant_id`. Code and name are stored as entered. Uniqueness is
 * case-insensitive across the installation.
 */
export const organisation = org.table(
  'organisation',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
  },
  (table) => [
    uniqueIndex('organisation_tenant_uidx').on(table.tenantId),
    uniqueIndex('organisation_tenant_code_lower_uidx').on(
      table.tenantId,
      sql`lower(${table.code})`,
    ),
    uniqueIndex('organisation_tenant_name_lower_uidx').on(
      table.tenantId,
      sql`lower(${table.name})`,
    ),
  ],
);

export const company = org.table(
  'company',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
    legalCompany: jsonb('legal_company').$type<LegalCompany | null>(),
  },
  (table) => [
    uniqueIndex('company_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
  ],
);

export const branch = org.table(
  'branch',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
    /** Site address. Null until the branch screen saves one. Required on save. */
    address: text('address'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    /** IANA zone, or null until one is set. Never a fixed offset. */
    timeZone: text('time_zone'),
    legalCompany: jsonb('legal_company').$type<LegalCompany | null>(),
  },
  (table) => [
    uniqueIndex('branch_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
    index('branch_tenant_company_idx').on(table.tenantId, table.companyId),
    check(
      'branch_time_zone_iana_chk',
      sql`${table.timeZone} is null or org.is_iana_time_zone(${table.timeZone})`,
    ),
    check(
      'branch_coordinates_chk',
      sql`(
        (${table.latitude} is null and ${table.longitude} is null)
        or (
          ${table.latitude} is not null
          and ${table.longitude} is not null
          and ${table.latitude} >= -90
          and ${table.latitude} <= 90
          and ${table.longitude} >= -180
          and ${table.longitude} <= 180
        )
      )`,
    ),
  ],
);

/** Company-owned. company_id, no branch_id. */
export const companySetting = org.table(
  'company_setting',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('company_setting_tenant_company_code_uidx').on(
      table.tenantId,
      table.companyId,
      table.code,
    ),
  ],
);

/** Branch-owned. branch_id, no company column. */
export const branchSetting = org.table(
  'branch_setting',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('branch_setting_tenant_branch_code_uidx').on(
      table.tenantId,
      table.branchId,
      table.code,
    ),
  ],
);

/**
 * One node of the hierarchy (ADR-0017). Company and branch units share the id
 * of their `org.company` and `org.branch` row and keep code and name there, so
 * their `code` and `name` are null. A hidden unit fills an unused level and has
 * no code. `inactive_from` is the first day the unit is no longer offered.
 */
export const unit = org.table(
  'unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    level: text('level').notNull(),
    code: text('code'),
    name: text('name'),
    hidden: boolean('hidden').notNull().default(false),
    activeFrom: date('active_from', { mode: 'string' }).notNull(),
    inactiveFrom: date('inactive_from', { mode: 'string' }),
    /** For a hidden unit, the parent it fills the level under. One hidden child per parent. */
    defaultFor: uuid('default_for'),
  },
  (table) => [
    unique('unit_tenant_id_uk').on(table.tenantId, table.id),
    unique('unit_tenant_id_level_uk').on(table.tenantId, table.id, table.level),
    uniqueIndex('unit_tenant_default_for_uidx')
      .on(table.tenantId, table.defaultFor)
      .where(sql`${table.defaultFor} is not null`),
    uniqueIndex('unit_tenant_level_code_lower_uidx')
      .on(table.tenantId, table.level, sql`lower(${table.code})`)
      .where(sql`${table.code} is not null`),
    index('unit_tenant_level_idx').on(table.tenantId, table.level),
    check(
      'unit_level_chk',
      sql`${table.level} in ('company', 'division', 'region_zone', 'region', 'zone', 'branch')`,
    ),
    check(
      'unit_shape_chk',
      sql`(
        (${table.level} in ('company', 'branch') and ${table.code} is null and ${table.name} is null and not ${table.hidden} and ${table.defaultFor} is null)
        or (${table.level} not in ('company', 'branch') and ${table.hidden} and ${table.code} is null and ${table.defaultFor} is not null)
        or (${table.level} not in ('company', 'branch') and not ${table.hidden} and ${table.code} is not null and ${table.name} is not null and ${table.defaultFor} is null)
      )`,
    ),
    check(
      'unit_inactive_after_active_chk',
      sql`${table.inactiveFrom} is null or ${table.inactiveFrom} >= ${table.activeFrom}`,
    ),
  ],
);

/**
 * A child's parent for a half-open date range [valid_from, valid_to). A null
 * `valid_to` is open-ended. `valid_to = valid_from` is an empty range: a placement
 * that was replaced before it applied on any day. One parent per child on any date is enforced by the
 * exclusion constraint `unit_link_one_parent` in migration 0005. Levels are
 * stored on the link so the database refuses a parent that is not exactly one
 * level above the child.
 */
export const unitLink = org.table(
  'unit_link',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    childId: uuid('child_id').notNull(),
    childLevel: text('child_level').notNull(),
    parentId: uuid('parent_id').notNull(),
    parentLevel: text('parent_level').notNull(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
  },
  (table) => [
    foreignKey({
      name: 'unit_link_child_fk',
      columns: [table.tenantId, table.childId, table.childLevel],
      foreignColumns: [unit.tenantId, unit.id, unit.level],
    }).onDelete('restrict'),
    foreignKey({
      name: 'unit_link_parent_fk',
      columns: [table.tenantId, table.parentId, table.parentLevel],
      foreignColumns: [unit.tenantId, unit.id, unit.level],
    }).onDelete('restrict'),
    index('unit_link_tenant_child_idx').on(table.tenantId, table.childId, table.validFrom),
    index('unit_link_tenant_parent_idx').on(table.tenantId, table.parentId, table.validFrom),
    check(
      'unit_link_levels_chk',
      sql`(${table.parentLevel}, ${table.childLevel}) in (
        ('company', 'division'),
        ('division', 'region_zone'),
        ('region_zone', 'region'),
        ('region', 'zone'),
        ('zone', 'branch')
      )`,
    ),
    check(
      'unit_link_range_chk',
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
  ],
);

/**
 * A cost centre is a reporting dimension, not a level of the hierarchy. It is mapped to
 * org units through `cost_centre_mapping`. Code is unique per tenant ignoring case and is
 * never reused. `must_be_chosen_on` lists transaction-type keys. It is configuration
 * only: no transaction exists yet to enforce it.
 */
export const costCentre = org.table(
  'cost_centre',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    description: text('description').notNull(),
    active: boolean('active').notNull().default(true),
    mustBeChosenOn: jsonb('must_be_chosen_on').$type<string[]>().notNull().default([]),
  },
  (table) => [
    unique('cost_centre_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('cost_centre_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
  ],
);

/**
 * A cost centre mapped to a unit of any level for a half-open date range
 * [valid_from, valid_to). Many-to-many. The same pair cannot overlap itself
 * (exclusion constraint `cost_centre_mapping_no_overlap` in migration 0007).
 */
export const costCentreMapping = org.table(
  'cost_centre_mapping',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    costCentreId: uuid('cost_centre_id').notNull(),
    unitId: uuid('unit_id').notNull(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
  },
  (table) => [
    foreignKey({
      name: 'cost_centre_mapping_cost_centre_fk',
      columns: [table.tenantId, table.costCentreId],
      foreignColumns: [costCentre.tenantId, costCentre.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'cost_centre_mapping_unit_fk',
      columns: [table.tenantId, table.unitId],
      foreignColumns: [unit.tenantId, unit.id],
    }).onDelete('restrict'),
    index('cost_centre_mapping_tenant_cc_idx').on(table.tenantId, table.costCentreId),
    index('cost_centre_mapping_tenant_unit_idx').on(table.tenantId, table.unitId),
    check(
      'cost_centre_mapping_range_chk',
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
  ],
);
