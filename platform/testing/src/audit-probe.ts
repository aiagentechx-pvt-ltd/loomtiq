import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { probeJsonb } from './audit-jsonb';

/**
 * A read-only view of `audit.audit_entry` for integration specs, so a spec can check the rows a
 * command audited. Product code reads audit only through `@loomtiq/audit`.
 */
export const auditEntryProbe = pgSchema('audit').table('audit_entry', {
  id: uuid('id').notNull(),
  changeSetId: uuid('change_set_id').notNull(),
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  action: text('action').notNull(),
  fieldName: text('field_name').notNull(),
  beforeValue: probeJsonb('before_value'),
  afterValue: probeJsonb('after_value'),
});
