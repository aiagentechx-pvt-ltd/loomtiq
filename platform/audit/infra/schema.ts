import { desc, sql, type SQLWrapper } from 'drizzle-orm';
import { check, index, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, uuidV7PrimaryKey } from '@loomtiq/db';
import { auditActionCheck } from './checks.sql-escape';
import { auditJsonb } from './audit-jsonb';

/** Postgres schema `audit`. Field history for every product. */
export const audit = moduleSchema('audit');

function notBlank(column: SQLWrapper) {
  return sql`char_length(btrim(${column})) > 0`;
}

/**
 * One row per changed field. `standardColumns()` is not used: an audit row
 * is not updated and has no version. `branch_id` is the record's branch, null
 * for a tenant-level master. The table stays tenant-owned for row-level security.
 */
export const auditEntry = audit.table(
  'audit_entry',
  {
    id: uuidV7PrimaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    changeSetId: uuid('change_set_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id').notNull(),
    actorLabel: text('actor_label').notNull(),
    branchId: uuid('branch_id'),
    moduleName: text('module').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    action: text('action').notNull(),
    fieldName: text('field_name').notNull(),
    beforeValue: auditJsonb('before_value'),
    afterValue: auditJsonb('after_value'),
  },
  (table) => [
    index('audit_entry_record_history').on(
      table.tenantId,
      table.moduleName,
      table.entity,
      table.entityId,
      desc(table.occurredAt),
      desc(table.id),
    ),
    index('audit_entry_change_set').on(table.tenantId, table.changeSetId),
    index('audit_entry_occurred').on(table.tenantId, desc(table.occurredAt), desc(table.id)),
    check(
      'audit_entry_actor_type',
      sql`${table.actorType} in ('user', 'integrator', 'system', 'operator')`,
    ),
    check('audit_entry_action', auditActionCheck(table.action)),
    check('audit_entry_actor_label_not_blank', notBlank(table.actorLabel)),
    check('audit_entry_module_not_blank', notBlank(table.moduleName)),
    check('audit_entry_entity_not_blank', notBlank(table.entity)),
    check('audit_entry_field_not_blank', notBlank(table.fieldName)),
  ],
);
