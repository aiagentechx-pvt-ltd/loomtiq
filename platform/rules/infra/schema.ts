import { sql } from 'drizzle-orm';
import { check, date, integer, jsonb, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema `rules`. Decision tables for every product. */
export const rules = moduleSchema('rules');

/**
 * One immutable version of one decision table for one tenant. A new version is
 * a new row with a higher `version` and a later `effective_from`; the app role
 * has no UPDATE or DELETE. `standardColumns()` is not used because a row is never updated.
 */
export const ruleDecision = rules.table(
  'rule_decision',
  {
    id: uuidV7PrimaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    decisionKey: text('decision_key').notNull(),
    version: integer('version').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    content: jsonb('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('rule_decision_tenant_key_version').on(table.tenantId, table.decisionKey, table.version),
    unique('rule_decision_tenant_key_effective').on(
      table.tenantId,
      table.decisionKey,
      table.effectiveFrom,
    ),
    check('rule_decision_version_positive', sql`${table.version} >= 1`),
    check('rule_decision_key_not_blank', sql`char_length(btrim(${table.decisionKey})) > 0`),
  ],
);
