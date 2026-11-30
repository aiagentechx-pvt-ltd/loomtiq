import { index, jsonb, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema } from '@loomtiq/db';

/** Postgres schema `write`. Command receipts (ADR-0008). */
const write = moduleSchema('write');

/**
 * One receipt per tenant and command id. No version or updated_*: a receipt
 * is never updated (as `audit.audit_entry`).
 */
export const commandReceipt = write.table(
  'command_receipt',
  {
    tenantId: uuid('tenant_id').notNull(),
    commandId: uuid('command_id').notNull(),
    commandType: text('command_type').notNull(),
    payloadHash: text('payload_hash').notNull(),
    result: jsonb('result').$type<unknown>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.commandId] }),
    index('command_receipt_created_at_idx').on(table.createdAt),
  ],
);
