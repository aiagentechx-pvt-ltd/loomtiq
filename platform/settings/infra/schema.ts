import { sql } from 'drizzle-orm';
import { boolean, check, date, index, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema `settings`. Scoped attribute values (technical plan D31). */
export const settings = moduleSchema('settings');

/**
 * One value of one attribute at one scope, for a half-open date range [valid_from, valid_to).
 * Tenant-owned.
 *
 * - `scope_unit_id` is the org unit the value is set at. The tenant level uses the tenant id, so
 *   the key has no null (a null never conflicts inside an exclusion constraint). Platform holds
 *   no foreign key to the product's units.
 * - `subject_key` is '' for a group with no subject, so it has no null either.
 * - The same scope, attribute and subject cannot overlap itself: exclusion constraint
 *   `setting_value_no_overlap` in migration 0001, because Drizzle cannot declare it.
 * - `locked` stops every level below this one from overriding the value.
 * - A value is never deleted: it is ended with `valid_to`.
 */
export const settingValue = settings.table(
  'setting_value',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    groupKey: text('group_key').notNull(),
    attributeKey: text('attribute_key').notNull(),
    subjectKey: text('subject_key').notNull().default(''),
    scopeLevel: text('scope_level').notNull(),
    scopeUnitId: uuid('scope_unit_id').notNull(),
    value: jsonb('value').$type<unknown>().notNull(),
    locked: boolean('locked').notNull().default(false),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
  },
  (table) => [
    index('setting_value_lookup_idx').on(
      table.tenantId,
      table.groupKey,
      table.subjectKey,
      table.scopeUnitId,
    ),
    check(
      'setting_value_range_chk',
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
    check(
      'setting_value_tenant_scope_chk',
      sql`(${table.scopeLevel} = 'tenant') = (${table.scopeUnitId} = ${table.tenantId})`,
    ),
  ],
);
