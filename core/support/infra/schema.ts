import { sql } from 'drizzle-orm';
import { check, index, integer, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema support. */
export const support = moduleSchema('support');

/**
 * A support ticket. Tenant-owned: the raiser may sit at any level, so which
 * tickets a caller sees is the list query's job, not row-level security's.
 *
 * `branch_id` names `org.branch` and is a checked id, not a foreign key (a module's migration role
 * has no REFERENCES privilege on another module's schema). The employee is stored as it was when
 * the ticket was raised, so the desk still sees who raised it after a Workforce change.
 */
export const ticket = support.table(
  'ticket',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    /** System number, such as `TKT26/1001/42`. Unique per tenant. */
    number: text('number').notNull(),
    employeeCode: text('employee_code').notNull(),
    employeeName: text('employee_name').notNull(),
    branchId: uuid('branch_id'),
    module: text('module').notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    priority: text('priority').notNull(),
    status: text('status').notNull().default('open'),
    screen: text('screen'),
    recordRef: text('record_ref'),
    requestId: text('request_id'),
  },
  (table) => [
    uniqueIndex('ticket_tenant_number_uidx').on(table.tenantId, table.number),
    uniqueIndex('ticket_tenant_id_uidx').on(table.tenantId, table.id),
    index('ticket_tenant_created_by_idx').on(table.tenantId, table.createdBy, table.createdAt),
    index('ticket_tenant_status_idx').on(table.tenantId, table.status, table.createdAt),
    check(
      'ticket_category_chk',
      sql`${table.category} in ('application-issue', 'transaction-error', 'access', 'how-to', 'other')`,
    ),
    check('ticket_priority_chk', sql`${table.priority} in ('low', 'medium', 'high', 'critical')`),
    check(
      'ticket_status_chk',
      sql`${table.status} in ('open', 'in-progress', 'resolved', 'closed')`,
    ),
    check('ticket_description_chk', sql`char_length(${table.description}) between 10 and 4000`),
  ],
);

/** One row per status the ticket has held, the first being `open`. Rows are only ever added. */
export const ticketHistory = support.table(
  'ticket_history',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ticketId: uuid('ticket_id').notNull(),
    status: text('status').notNull(),
    note: text('note'),
    /** Display name of who made the change. */
    byName: text('by_name').notNull(),
  },
  (table) => [
    index('ticket_history_ticket_idx').on(table.tenantId, table.ticketId, table.createdAt),
    check(
      'ticket_history_status_chk',
      sql`${table.status} in ('open', 'in-progress', 'resolved', 'closed')`,
    ),
  ],
);

/**
 * The last number given out for each series (`TKT26/1001`: prefix, year and branch code). The
 * counter moves in the transaction that raises the ticket, so a rolled-back ticket gives its
 * number back and numbers have no gaps.
 */
export const ticketCounter = support.table(
  'ticket_counter',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    series: text('series').notNull(),
    lastValue: integer('last_value').notNull(),
  },
  (table) => [uniqueIndex('ticket_counter_tenant_series_uidx').on(table.tenantId, table.series)],
);
