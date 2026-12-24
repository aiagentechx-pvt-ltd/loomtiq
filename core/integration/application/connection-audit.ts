import { payloadHash, type AuditedRow } from '@loomtiq/write';
import type { ConnectionRow, FlowRow } from '../infra/connection-repository';
import type { AttemptRow } from '../infra/delivery-attempt-repository';
import type { DeliveryRow } from '../infra/delivery-repository';
import type { RunRow } from '../infra/run-repository';
import type { UnitMappingRow } from '../infra/unit-mapping-repository';

interface Audited {
  readonly id: string;
  readonly branchId: string;
}

/** The values of a row before and after a change. A new row has no `before`. */
interface Change<TValues> {
  readonly before?: TValues;
  readonly after: TValues;
}

type ConnectionValues = Partial<
  Pick<
    ConnectionRow,
    | 'name'
    | 'adapterKey'
    | 'settings'
    | 'sandbox'
    | 'state'
    | 'sendsInParallelMax'
    | 'retryWaitsMinutes'
    | 'adapterTimeoutSeconds'
    | 'unitMappingsVersion'
  >
>;
type FlowValues = Pick<FlowRow, 'flowKey' | 'state' | 'switchedOnAt'>;

/** One field for each setting: all of them together can be larger than one audit value may be. */
function connectionFields({ settings = {}, ...values }: ConnectionValues) {
  return {
    name: values.name,
    adapter_key: values.adapterKey,
    sandbox: values.sandbox,
    state: values.state,
    sends_in_parallel_max: values.sendsInParallelMax,
    retry_waits_minutes: values.retryWaitsMinutes,
    adapter_timeout_seconds: values.adapterTimeoutSeconds,
    unit_mappings_version: values.unitMappingsVersion,
    ...Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [`setting_${key}`, value]),
    ),
  };
}

function flowFields({ flowKey, state, switchedOnAt }: FlowValues) {
  return { flow_key: flowKey, state, switched_on_at: switchedOnAt?.toISOString() ?? null };
}

type Fields = Readonly<Record<string, AuditedRow['fields'][number]['after']>>;

function auditRow(entity: string, row: Audited, { before, after }: Change<Fields>): AuditedRow {
  const names = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  return {
    entity,
    entityId: row.id,
    branchId: row.branchId,
    action: before ? 'update' : 'insert',
    outcome: before ? 'updated' : 'created',
    fields: [...names].map((field) => ({
      field,
      before: before?.[field],
      after: after[field],
    })),
  };
}

export function connectionAudit(
  row: Audited,
  { before, after }: Change<ConnectionValues>,
): AuditedRow {
  return auditRow('connection', row, {
    before: before && connectionFields(before),
    after: connectionFields(after),
  });
}

export function flowAudit(row: Audited, { before, after }: Change<FlowValues>): AuditedRow {
  return auditRow('flow', row, { before: before && flowFields(before), after: flowFields(after) });
}

/** A saved mapping is never changed, so it is only ever audited as new. */
export function unitMappingAudit(row: UnitMappingRow): AuditedRow {
  return auditRow('unit_mapping', row, {
    after: {
      set_version: row.setVersion,
      unit_code: row.unitCode,
      external_unit_code: row.externalUnitCode,
      decimals: row.decimals,
    },
  });
}

/** Leaves the record out: it is on the delivery, and can be larger than one audit value may be. */
export function newDeliveryAudit(
  row: Audited & Pick<DeliveryRow, 'sourceEventId' | 'flowKey' | 'status'>,
): AuditedRow {
  return auditRow('delivery', row, {
    after: { source_event_id: row.sourceEventId, flow_key: row.flowKey, status: row.status },
  });
}

export function cursorAudit(row: Audited, { before, after }: Change<Date>): AuditedRow {
  return auditRow('intake_cursor', row, {
    before: before && { read_up_to: before.toISOString() },
    after: { read_up_to: after.toISOString() },
  });
}

type DeliveryValues = Pick<
  DeliveryRow,
  | 'record'
  | 'status'
  | 'dataTries'
  | 'transientFailures'
  | 'attemptCount'
  | 'nextAttemptAt'
  | 'sandbox'
  | 'unitMappingsVersion'
  | 'errorClass'
  | 'errorMessage'
  | 'externalSystem'
  | 'externalDocumentNumber'
  | 'externalYear'
  | 'externalLines'
  | 'closedById'
  | 'closeReason'
>;

/** The record and the external lines go in as hashes: they can be larger than one audit value may be. */
function deliveryFields(values: DeliveryValues) {
  return {
    record_hash: values.record && payloadHash(values.record),
    status: values.status,
    data_tries: values.dataTries,
    transient_failures: values.transientFailures,
    attempt_count: values.attemptCount,
    next_attempt_at: values.nextAttemptAt?.toISOString() ?? null,
    sandbox: values.sandbox,
    unit_mappings_version: values.unitMappingsVersion,
    error_class: values.errorClass,
    error_message: values.errorMessage,
    external_system: values.externalSystem,
    external_document_number: values.externalDocumentNumber,
    external_year: values.externalYear,
    external_lines_hash: values.externalLines && payloadHash(values.externalLines),
    closed_by_id: values.closedById,
    close_reason: values.closeReason,
  };
}

export function deliveryAudit(
  row: Audited,
  { before, after }: { readonly before: DeliveryValues; readonly after: DeliveryValues },
): AuditedRow {
  return auditRow('delivery', row, {
    before: deliveryFields(before),
    after: deliveryFields(after),
  });
}

/** What was sent goes in as its hash (ADR-0012, 21 December, point 6). The attempt keeps it whole. */
export function attemptAudit(row: AttemptRow): AuditedRow {
  return auditRow('delivery_attempt', row, {
    after: {
      delivery_id: row.deliveryId,
      run_id: row.runId,
      attempt_number: row.attemptNumber,
      outcome: row.outcome,
      payload_hash: row.payload && payloadHash(row.payload),
    },
  });
}

type RunValues = Pick<
  RunRow,
  'startedAt' | 'finishedAt' | 'leaseUntil' | 'read' | 'sent' | 'failed' | 'notRouted'
>;

function runFields(values: RunValues) {
  return {
    started_at: values.startedAt.toISOString(),
    finished_at: values.finishedAt?.toISOString() ?? null,
    lease_until: values.leaseUntil?.toISOString() ?? null,
    read: values.read,
    sent: values.sent,
    failed: values.failed,
    not_routed: values.notRouted,
  };
}

export function runAudit(row: Audited, { before, after }: Change<RunValues>): AuditedRow {
  return auditRow('run', row, { before: before && runFields(before), after: runFields(after) });
}
