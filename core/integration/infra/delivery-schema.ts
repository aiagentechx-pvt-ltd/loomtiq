import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgColumn,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  attemptOutcomes,
  deliveryStatuses,
  errorClasses,
  integrationOperationLimits,
  inventoryEventNames,
  outboundRecordKinds,
  runKinds,
  runTriggers,
  type ExternalReference,
  type OutboundRecord,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, textOfLength } from './check-sql';
import { connectionForeignKey, integration } from './schema';

/** `storedMessage` makes a message fit: a refused message would lose the attempt. */
export const MESSAGE_LENGTH = 1000;

/** One pass of a worker over a connection: intake and sending, or a stock check. */
export const run = integration.table(
  'run',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    kind: text('kind', { enum: runKinds }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Null while the run is open. */
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
    /** Set while the run is open. After it, the worker has stopped and the next pass closes the run. */
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'date' }),
    read: integer('read').notNull().default(0),
    sent: integer('sent').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    notRouted: integer('not_routed').notNull().default(0),
  },
  (table) => [
    unique('run_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('run_open_connection_uidx')
      .on(table.tenantId, table.connectionId)
      .where(sql`${table.finishedAt} is null`),
    index('run_connection_started_idx').on(table.tenantId, table.connectionId, table.startedAt),
    index('run_started_idx').on(table.tenantId, table.startedAt, table.id),
    connectionForeignKey('run_connection_fk', table),
    check('run_kind_chk', checkInList(table.kind, runKinds)),
    check('run_finished_chk', sql`${table.finishedAt} >= ${table.startedAt}`),
    check('run_lease_chk', sql`(${table.finishedAt} is null) = (${table.leaseUntil} is not null)`),
    check(
      'run_counts_chk',
      sql`${table.read} >= 0 and ${table.sent} >= 0 and ${table.failed} >= 0 and ${table.notRouted} >= 0`,
    ),
  ],
);

type DeliveryColumns<Name extends keyof typeof delivery.$inferSelect> = Record<Name, PgColumn>;

/** The external system's answer is complete, and a delivery that has arrived has one. */
function answerChecks(
  table: DeliveryColumns<
    | 'status'
    | 'sandbox'
    | 'unitMappingsVersion'
    | 'externalSystem'
    | 'externalLines'
    | 'externalDocumentNumber'
    | 'externalYear'
  >,
) {
  return [
    // Not "has a reference means delivered": a system that takes lines one by one can hold some.
    check(
      'delivery_external_reference_chk',
      sql`num_nonnulls(${table.externalSystem}, ${table.externalLines}) in (0, 2) and (${table.externalSystem} is null or ${table.sandbox} is not null)`,
    ),
    check(
      'delivery_external_document_chk',
      sql`${table.externalSystem} is not null or num_nonnulls(${table.externalDocumentNumber}, ${table.externalYear}) = 0`,
    ),
    check(
      'delivery_delivered_chk',
      sql`${table.status} <> 'delivered' or num_nonnulls(${table.externalSystem}, ${table.unitMappingsVersion}) = 2`,
    ),
    check(
      'delivery_marked_posted_chk',
      sql`${table.status} <> 'marked_posted' or (num_nonnulls(${table.externalSystem}, ${table.externalDocumentNumber}) = 2 and ${table.unitMappingsVersion} is null and not ${table.sandbox})`,
    ),
  ];
}

/** What the claim writes: a worker that takes over a stopped send must know its target and mappings. */
function claimChecks(
  table: DeliveryColumns<'status' | 'leaseUntil' | 'sandbox' | 'unitMappingsVersion'>,
) {
  return [
    check(
      'delivery_lease_chk',
      sql`(${table.status} = 'sending') = (${table.leaseUntil} is not null)`,
    ),
    check(
      'delivery_claim_chk',
      sql`${table.status} <> 'sending' or num_nonnulls(${table.sandbox}, ${table.unitMappingsVersion}) = 2`,
    ),
  ];
}

/** A person closed the delivery exactly when it is ignored or marked posted, and gave a reason to ignore it. */
function closingChecks(
  table: DeliveryColumns<'status' | 'closedById' | 'closedByName' | 'closeReason'>,
) {
  return [
    check(
      'delivery_closed_by_chk',
      sql`num_nonnulls(${table.closedById}, ${table.closedByName}) = case when ${table.status} in ('ignored', 'marked_posted') then 2 else 0 end`,
    ),
    check(
      'delivery_close_reason_chk',
      sql`(${table.status} = 'ignored') = (${table.closeReason} is not null)`,
    ),
    check(
      'delivery_close_reason_length_chk',
      textOfLength(table.closeReason, integrationOperationLimits.reasonLength),
    ),
  ];
}

/**
 * One event that must reach the external system on one flow. The row's id is the reference the
 * adapter writes into the document, so it never changes, also when the document is sent again.
 */
export const delivery = integration.table(
  'delivery',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    connectionId: uuid('connection_id').notNull(),
    flowKey: text('flow_key', { enum: outboundRecordKinds }).notNull(),
    /** Owner: inventory.outbox_event.id. A checked id, not a foreign key. */
    sourceEventId: uuid('source_event_id').notNull(),
    sourceEventName: text('source_event_name').notNull(),
    /** Owner: inventory.movement.id. A checked id, not a foreign key. */
    sourceMovementId: uuid('source_movement_id').notNull(),
    /** The movement a reversal undoes, or else the movement itself: deliveries of one key go in order. */
    orderingKey: uuid('ordering_key').notNull(),
    documentCode: text('document_code'),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    /** Null while it is not built, for example because an id has no code. */
    record: jsonb('record').$type<OutboundRecord>(),
    status: text('status', { enum: deliveryStatuses }).notNull(),
    /** Data failures since a person last retried it. */
    dataTries: integer('data_tries').notNull().default(0),
    /** Failures in a row because the external system was down, throttled or unsure. Any other answer sets it to 0. */
    transientFailures: integer('transient_failures').notNull().default(0),
    attemptCount: integer('attempt_count').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    /** After this instant a delivery that is still `sending` has an unknown outcome. */
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'date' }),
    /**
     * Where the last send went and the mapping set version it used, both set by the claim.
     * Marking a delivery posted sets false and null: a person posted it, in the real system.
     */
    sandbox: boolean('sandbox'),
    unitMappingsVersion: integer('unit_mappings_version'),
    errorClass: text('error_class', { enum: errorClasses }),
    errorMessage: text('error_message'),
    /** The external system's answer. `ask-adapter.ts` checks that its text can be stored. */
    externalSystem: text('external_system'),
    externalDocumentNumber: text('external_document_number'),
    externalYear: text('external_year'),
    externalLines: jsonb('external_lines').$type<ExternalReference['lines']>(),
    /** The person who ignored it or marked it posted. */
    closedById: uuid('closed_by_id'),
    closedByName: text('closed_by_name'),
    closeReason: text('close_reason'),
  },
  (table) => [
    unique('delivery_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('delivery_event_uk').on(
      table.tenantId,
      table.connectionId,
      table.flowKey,
      table.sourceEventId,
    ),
    index('delivery_due_idx').on(
      table.tenantId,
      table.connectionId,
      table.status,
      table.nextAttemptAt,
    ),
    index('delivery_ordering_idx').on(
      table.tenantId,
      table.connectionId,
      table.orderingKey,
      table.createdAt,
      table.id,
    ),
    // Delivered rows are never deleted, so the table only grows. These keep the delivery list and the
    // health read fast.
    index('delivery_list_idx').on(table.tenantId, table.status, table.createdAt, table.id),
    index('delivery_flow_sent_idx').on(
      table.tenantId,
      table.connectionId,
      table.flowKey,
      table.status,
      table.updatedAt,
    ),
    connectionForeignKey('delivery_connection_fk', table),
    check('delivery_flow_key_chk', checkInList(table.flowKey, outboundRecordKinds)),
    check(
      'delivery_event_name_chk',
      checkInList(table.sourceEventName, Object.values(inventoryEventNames)),
    ),
    check('delivery_status_chk', checkInList(table.status, deliveryStatuses)),
    check(
      'delivery_counts_chk',
      sql`${table.dataTries} >= 0 and ${table.transientFailures} >= 0 and ${table.attemptCount} >= 0`,
    ),
    check(
      'delivery_next_attempt_chk',
      sql`(${table.status} = 'waiting') = (${table.nextAttemptAt} is not null)`,
    ),
    ...claimChecks(table),
    check('delivery_error_class_chk', checkInList(table.errorClass, errorClasses)),
    check(
      'delivery_stopped_chk',
      sql`${table.status} not in ('waiting', 'held', 'error') or ${table.errorClass} is not null`,
    ),
    check('delivery_error_message_chk', textOfLength(table.errorMessage, MESSAGE_LENGTH)),
    ...answerChecks(table),
    ...closingChecks(table),
  ],
);

/** Append-only: one try of a delivery, with what was sent and what came back. It can stop before the adapter is called. */
export const deliveryAttempt = integration.table(
  'delivery_attempt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    deliveryId: uuid('delivery_id').notNull(),
    runId: uuid('run_id').notNull(),
    attemptNumber: integer('attempt_number').notNull(),
    trigger: text('trigger', { enum: runTriggers }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }).notNull(),
    outcome: text('outcome', { enum: attemptOutcomes }).notNull(),
    errorClass: text('error_class', { enum: errorClasses }),
    message: text('message'),
    sandbox: boolean('sandbox').notNull(),
    /** The record as sent. Null when nothing was sent, such as a document found by its reference. */
    payload: jsonb('payload').$type<OutboundRecord>(),
  },
  (table) => [
    unique('delivery_attempt_number_uk').on(table.tenantId, table.deliveryId, table.attemptNumber),
    index('delivery_attempt_run_idx').on(table.tenantId, table.runId),
    foreignKey({
      name: 'delivery_attempt_delivery_fk',
      columns: [table.tenantId, table.branchId, table.deliveryId],
      foreignColumns: [delivery.tenantId, delivery.branchId, delivery.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'delivery_attempt_run_fk',
      columns: [table.tenantId, table.branchId, table.runId],
      foreignColumns: [run.tenantId, run.branchId, run.id],
    }).onDelete('restrict'),
    check('delivery_attempt_number_chk', sql`${table.attemptNumber} >= 1`),
    check('delivery_attempt_trigger_chk', checkInList(table.trigger, runTriggers)),
    check('delivery_attempt_finished_chk', sql`${table.finishedAt} >= ${table.startedAt}`),
    check('delivery_attempt_outcome_chk', checkInList(table.outcome, attemptOutcomes)),
    check('delivery_attempt_error_class_chk', checkInList(table.errorClass, errorClasses)),
    check(
      'delivery_attempt_failed_chk',
      sql`(${table.outcome} in ('failed', 'unknown_outcome')) = (${table.errorClass} is not null)`,
    ),
    check(
      'delivery_attempt_payload_chk',
      sql`${table.outcome} <> 'delivered' or ${table.payload} is not null`,
    ),
    check('delivery_attempt_message_chk', textOfLength(table.message, MESSAGE_LENGTH)),
  ],
);
