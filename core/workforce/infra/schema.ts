import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema workforce. */
export const workforce = moduleSchema('workforce');

/**
 * The employee master. The code is the ERP user ID. It is stored as typed,
 * unique per tenant ignoring case, never reused (rows are never deleted), and
 * never changes (a trigger refuses it).
 *
 * `company_id` and `home_branch_id` name `org.company` and `org.branch`. They
 * are checked ids, not foreign keys: a module's migration role has no
 * REFERENCES privilege on another module's schema. The write path reads both
 * through `@loomtiq/org` before it stores them.
 *
 * Division is not here yet. The org hierarchy merge adds `division_id`.
 */
export const employee = workforce.table(
  'employee',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    code: text('code').notNull(),
    fullName: text('full_name').notNull(),
    designation: text('designation').notNull(),
    dateOfJoining: date('date_of_joining', { mode: 'string' }).notNull(),
    workEmail: text('work_email'),
    mobile: text('mobile'),
    companyId: uuid('company_id').notNull(),
    homeBranchId: uuid('home_branch_id').notNull(),
    /** `active` or `inactive`. An administrator or the exit policy changes it. */
    status: text('status').notNull().default('active'),
    statusReason: text('status_reason'),
    /** Business date of the last status change. */
    statusEffectiveOn: date('status_effective_on', { mode: 'string' }),
    /** `loomtiq` for the screens. Otherwise the name of the customer's HRMS. */
    source: text('source').notNull().default(ownEmploymentSource),
    externalRef: text('external_ref'),
  },
  (table) => [
    uniqueIndex('employee_tenant_id_uidx').on(table.tenantId, table.id),
    uniqueIndex('employee_tenant_code_lower_uidx').on(table.tenantId, sql`lower(${table.code})`),
    uniqueIndex('employee_tenant_source_external_ref_uidx')
      .on(table.tenantId, table.source, table.externalRef)
      .where(sql`${table.externalRef} is not null`),
    index('employee_tenant_home_branch_idx').on(table.tenantId, table.homeBranchId),
    index('employee_tenant_company_idx').on(table.tenantId, table.companyId),
    index('employee_tenant_status_idx').on(table.tenantId, table.status),
    check('employee_status_chk', sql`${table.status} in ('active', 'inactive')`),
    check(
      'employee_status_effective_chk',
      sql`(${table.statusReason} is null) = (${table.statusEffectiveOn} is null)`,
    ),
  ],
);

/**
 * Context for an exit: the last working day, why, and full-and-final
 * settlement. One per employee. Approved is final. Only the settlement fields
 * change afterwards.
 */
export const separation = workforce.table(
  'separation',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    employeeId: uuid('employee_id').notNull(),
    lastWorkingDay: date('last_working_day', { mode: 'string' }).notNull(),
    reason: text('reason').notNull(),
    remarks: text('remarks').notNull().default(''),
    state: text('state').notNull().default('draft'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    fnfStatus: text('fnf_status').notNull().default('pending'),
    fnfSettledOn: date('fnf_settled_on', { mode: 'string' }),
    fnfReference: text('fnf_reference'),
    /** Set when the employee is made active again. A superseded separation never changes the status. */
    supersededAt: timestamp('superseded_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('separation_tenant_employee_current_uidx')
      .on(table.tenantId, table.employeeId)
      .where(sql`${table.supersededAt} is null`),
    index('separation_tenant_employee_idx').on(table.tenantId, table.employeeId),
    check(
      'separation_superseded_chk',
      sql`${table.supersededAt} is null or ${table.state} = 'approved'`,
    ),
    foreignKey({
      name: 'separation_employee_fk',
      columns: [table.tenantId, table.employeeId],
      foreignColumns: [employee.tenantId, employee.id],
    }).onDelete('restrict'),
    check(
      'separation_reason_chk',
      sql`${table.reason} in ('resigned', 'terminated', 'retired', 'absconded', 'other')`,
    ),
    check('separation_state_chk', sql`${table.state} in ('draft', 'approved')`),
    check(
      'separation_fnf_status_chk',
      sql`${table.fnfStatus} in ('not_applicable', 'pending', 'settled')`,
    ),
    check(
      'separation_approval_chk',
      sql`(${table.state} = 'approved') = (${table.approvedBy} is not null and ${table.approvedAt} is not null)`,
    ),
    check(
      'separation_fnf_settled_chk',
      sql`(${table.fnfStatus} = 'settled') = (${table.fnfSettledOn} is not null and ${table.fnfReference} is not null)`,
    ),
  ],
);

/**
 * Outbox of status changes. One row per change, written in the same
 * transaction as the change. A consumer in the access module blocks the ERP
 * user and revokes the IAM session, then sets `processed_at`. Rows are never
 * deleted, and a trigger lets only `processed_at` (once) and the standard update
 * columns change.
 *
 * The row id is the event id. `created_at` is the instant of the change.
 */
export const employmentEvent = workforce.table(
  'employment_event',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    employeeId: uuid('employee_id').notNull(),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
    reason: text('reason').notNull(),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    trigger: text('trigger').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    foreignKey({
      name: 'employment_event_employee_fk',
      columns: [table.tenantId, table.employeeId],
      foreignColumns: [employee.tenantId, employee.id],
    }).onDelete('restrict'),
    index('employment_event_tenant_employee_idx').on(table.tenantId, table.employeeId),
    index('employment_event_unprocessed_idx')
      .on(table.tenantId, table.createdAt)
      .where(sql`${table.processedAt} is null`),
    check('employment_event_from_chk', sql`${table.fromStatus} in ('active', 'inactive')`),
    check(
      'employment_event_to_chk',
      sql`${table.toStatus} in ('active', 'inactive') and ${table.toStatus} <> ${table.fromStatus}`,
    ),
    check(
      'employment_event_trigger_chk',
      sql`${table.trigger} in ('admin', 'policy_on_separation_approved', 'policy_on_fnf_settled', 'external')`,
    ),
  ],
);

/** An administrator or Workforce user asks for an employee to be given ERP access. */
export const accessRequest = workforce.table(
  'access_request',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    employeeId: uuid('employee_id').notNull(),
    requestedBy: uuid('requested_by').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    /** Intended roles and branches, in the requester's words. */
    note: text('note').notNull(),
    state: text('state').notNull().default('open'),
    closedBy: uuid('closed_by'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    foreignKey({
      name: 'access_request_employee_fk',
      columns: [table.tenantId, table.employeeId],
      foreignColumns: [employee.tenantId, employee.id],
    }).onDelete('restrict'),
    index('access_request_tenant_employee_idx').on(table.tenantId, table.employeeId),
    uniqueIndex('access_request_one_open_uidx')
      .on(table.tenantId, table.employeeId)
      .where(sql`${table.state} = 'open'`),
    check('access_request_state_chk', sql`${table.state} in ('open', 'fulfilled', 'cancelled')`),
    check(
      'access_request_closed_chk',
      sql`(${table.state} = 'open') = (${table.closedAt} is null and ${table.closedBy} is null)`,
    ),
  ],
);

/**
 * Idempotency record for an event from another Workforce source. The pair (source,
 * event id) is applied once. A replay finds the row and changes nothing.
 */
export const externalEventReceipt = workforce.table(
  'external_event_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    source: text('source').notNull(),
    eventId: text('event_id').notNull(),
    kind: text('kind').notNull(),
    employeeId: uuid('employee_id'),
    /** `applied`, or `failed` when the event was refused. A failed event is skipped, not retried. */
    outcome: text('outcome').notNull().default('applied'),
    failure: text('failure'),
  },
  (table) => [
    uniqueIndex('external_event_receipt_tenant_source_event_uidx').on(
      table.tenantId,
      table.source,
      table.eventId,
    ),
    foreignKey({
      name: 'external_event_receipt_employee_fk',
      columns: [table.tenantId, table.employeeId],
      foreignColumns: [employee.tenantId, employee.id],
    }).onDelete('restrict'),
    index('external_event_receipt_employee_idx').on(table.tenantId, table.employeeId),
    check('external_event_receipt_outcome_chk', sql`${table.outcome} in ('applied', 'failed')`),
    check(
      'external_event_receipt_failure_chk',
      sql`(${table.outcome} = 'failed') = (${table.failure} is not null)`,
    ),
  ],
);
