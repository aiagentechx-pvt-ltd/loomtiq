import { integer, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from './uuidv7';

/** Time-ordered primary key. The application mints the id, including offline clients. */
export function uuidV7PrimaryKey(name = 'id') {
  return uuid(name)
    .primaryKey()
    .$defaultFn(() => uuidv7());
}

/**
 * Columns on a tenant-owned row: who created and updated it, when, and the
 * optimistic-concurrency version. Call this once per table.
 * `branch_id` and `company_id` are not standard columns. Branch-owned
 * rows add `branch_id` and company-owned rows add `company_id` from `@loomtiq/tenancy`.
 * Nothing here bumps `version` or `updated_at`; the write API does.
 */
export function standardColumns() {
  return {
    tenantId: uuid('tenant_id').notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedBy: uuid('updated_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  };
}
