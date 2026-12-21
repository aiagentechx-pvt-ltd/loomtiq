import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  boolean,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  labelKinds,
  labelSubjectKinds,
  labellingLimits,
  printOutcomes,
  printerResolutions,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';

/**
 * Postgres schema labelling: the printer registry and the append-only print log.
 * Ids of other modules (handling unit, place, declared package) are checked ids, not foreign keys.
 */
export const labelling = moduleSchema('labelling');

const IPV4_PATTERN = '^[0-9]{1,3}(\\.[0-9]{1,3}){3}$';
const REASON_CODE_PATTERN = `^[a-z0-9_]{1,${labellingLimits.reasonCodeLength}}$`;

/** CHECK `column in ('a', 'b')` from a contract list (our values, never user input). */
function inList(column: SQL, values: readonly (string | number)[]): SQL {
  const list = values.map((value) => (typeof value === 'number' ? value : `'${value}'`)).join(', ');
  return sql`${column} in (${sql.raw(list)})`;
}

/**
 * A network label printer. The name is unique per tenant and branch ignoring case: the unique
 * index is on `lower(name)`, as master data does for its codes. The port is not stored: it is fixed
 * in the contract (ADR-0033 D3).
 */
export const printer = labelling.table(
  'printer',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    name: text('name').notNull(),
    /** IPv4 address as written. The deployment allow-list is checked on every send, not here. */
    host: text('host').notNull(),
    dpi: integer('dpi').notNull(),
    labelWidthMm: integer('label_width_mm').notNull(),
    labelHeightMm: integer('label_height_mm').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('printer_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('printer_tenant_branch_name_lower_uidx').on(
      table.tenantId,
      table.branchId,
      sql`lower(${table.name})`,
    ),
    check(
      'printer_name_chk',
      sql`char_length(${table.name}) between 1 and ${sql.raw(String(labellingLimits.nameLengthMax))}`,
    ),
    check('printer_host_chk', sql`${table.host} ~ ${sql.raw(`'${IPV4_PATTERN}'`)}`),
    check('printer_dpi_chk', inList(sql`${table.dpi}`, printerResolutions)),
    check('printer_label_width_chk', sql`${table.labelWidthMm} between 20 and 120`),
    check('printer_label_height_chk', sql`${table.labelHeightMm} between 10 and 200`),
  ],
);

/**
 * Append-only: one row per print request. A reprint names the job it repeats and a reason code
 * from the pack's list. `command_id` is the idempotency key of ADR-0008.
 */
export const printJob = labelling.table(
  'print_job',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    commandId: uuid('command_id').notNull(),
    kind: text('kind').notNull(),
    printerId: uuid('printer_id').notNull(),
    copies: integer('copies').notNull(),
    /** The first print this one repeats; null for a first print. */
    reprintOfJobId: uuid('reprint_of_job_id'),
    /** From the pack's reprint reasons; set only on a reprint. */
    reasonCode: text('reason_code'),
  },
  (table) => [
    unique('print_job_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('print_job_tenant_command_uidx').on(table.tenantId, table.commandId),
    index('print_job_tenant_branch_printer_idx').on(
      table.tenantId,
      table.branchId,
      table.printerId,
    ),
    index('print_job_tenant_reprint_of_idx').on(table.tenantId, table.reprintOfJobId),
    foreignKey({
      name: 'print_job_printer_fk',
      columns: [table.tenantId, table.branchId, table.printerId],
      foreignColumns: [printer.tenantId, printer.branchId, printer.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'print_job_reprint_of_fk',
      columns: [table.tenantId, table.branchId, table.reprintOfJobId],
      foreignColumns: [table.tenantId, table.branchId, table.id],
    }).onDelete('restrict'),
    check('print_job_kind_chk', inList(sql`${table.kind}`, labelKinds)),
    check(
      'print_job_copies_chk',
      sql`${table.copies} between 1 and ${sql.raw(String(labellingLimits.copiesMax))}`,
    ),
    check(
      'print_job_reprint_chk',
      sql`(${table.reprintOfJobId} is null) = (${table.reasonCode} is null)`,
    ),
    check(
      'print_job_reason_code_chk',
      sql`${table.reasonCode} is null or ${table.reasonCode} ~ ${sql.raw(`'${REASON_CODE_PATTERN}'`)}`,
    ),
  ],
);

/**
 * Append-only: one row per label in a job, with the code as it was printed. The subject id is
 * null when the label has no record behind it.
 */
export const printJobLabel = labelling.table(
  'print_job_label',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    jobId: uuid('job_id').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: uuid('subject_id'),
    subjectCode: text('subject_code').notNull(),
  },
  (table) => [
    index('print_job_label_job_idx').on(table.tenantId, table.jobId),
    index('print_job_label_subject_idx').on(table.tenantId, table.subjectKind, table.subjectId),
    foreignKey({
      name: 'print_job_label_job_fk',
      columns: [table.tenantId, table.branchId, table.jobId],
      foreignColumns: [printJob.tenantId, printJob.branchId, printJob.id],
    }).onDelete('restrict'),
    check('print_job_label_subject_kind_chk', inList(sql`${table.subjectKind}`, labelSubjectKinds)),
    check('print_job_label_subject_code_chk', sql`char_length(${table.subjectCode}) >= 1`),
  ],
);

/**
 * Append-only: one row per send attempt. A job stored with no outcome was never sent; a resend
 * adds a row.
 */
export const printJobOutcome = labelling.table(
  'print_job_outcome',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    jobId: uuid('job_id').notNull(),
    outcome: text('outcome').notNull(),
    attemptedAt: timestamp('attempted_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    index('print_job_outcome_job_idx').on(table.tenantId, table.jobId),
    foreignKey({
      name: 'print_job_outcome_job_fk',
      columns: [table.tenantId, table.branchId, table.jobId],
      foreignColumns: [printJob.tenantId, printJob.branchId, printJob.id],
    }).onDelete('restrict'),
    check('print_job_outcome_chk', inList(sql`${table.outcome}`, printOutcomes)),
  ],
);
