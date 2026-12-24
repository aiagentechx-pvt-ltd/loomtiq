import type { AuditedRow } from '@loomtiq/write';
import type { ConnectionRow, FlowRow } from '../infra/connection-repository';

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
