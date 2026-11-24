import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { ScopedRecordNotFoundError } from '@loomtiq/tenancy';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  fieldsFromIssues,
  type AuditedRow,
  type WriteCommand,
  type WriteStamp,
} from '@loomtiq/write';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { readBranchByCode, readCompany } from '@loomtiq/org';
import { z } from 'zod';
import { employeeSyncSave } from '../domain/permissions';
import { WorkforceRuleError } from '../domain/rules';
import {
  externalEmploymentEventSchema,
  type EmploymentSource,
  type ExternalEmploymentEvent,
} from '../domain/employment-source';
import {
  findEmployeeByCode,
  findEmployeeByExternalRef,
  findReceipt,
  insertEmployee,
  insertReceipt,
  setReceiptEmployee,
  updateEmployeeProfile,
  type EmployeeRecord,
  type ReceiptRecord,
} from '../infra/repository';
import { employeeRow, eventRow, separationRow } from './audit';
import { assertCan, orgCaller, writeCaller, type WorkforceWriteDeps } from './deps';
import { fromRule, invalidField, isConstraintViolation, notFound } from './errors';
import { changeStatus } from './status';

const SYNC = permissionKey(employeeSyncSave);
const RECEIPT_CONSTRAINT = 'external_event_receipt_tenant_source_event_uidx';
const MAX_FAILURE = 500;

export interface ExternalEventResult {
  /**
   * `duplicate`: the event id was applied before, so nothing changed.
   * `failed`: the event was refused. A failure receipt keeps it from being tried
   * again, so the sender corrects it under a new event id.
   */
  readonly outcome: 'applied' | 'duplicate' | 'failed';
  readonly employeeId: string | null;
  /** Why the event failed. Set when `outcome` is `failed`. */
  readonly reason?: string;
}

/** Where a joined event's branch and company were found, read before the write opens. */
interface JoinedRefs {
  readonly branchId: string;
  readonly companyId: string;
}

interface Outcome {
  id: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
  result: ExternalEventResult;
  audit: readonly AuditedRow[];
}

/** The event id was seen before. Thrown inside the write so nothing is written, audit included. */
class ReplayedEvent extends Error {
  constructor(readonly receipt: ReceiptRecord) {
    super('replayed external event');
  }
}

interface EventKey {
  source: string;
  eventId: string;
  kind: string;
}

/**
 * Apply one event from another Workforce source, once, under the same rules as the
 * screens (the contract field schemas, a real calendar date, an active company).
 *
 * The receipt for (source, event id) is written FIRST, in the transaction that
 * applies the event. Two deliveries that race both try the receipt: the second
 * waits on the unique index and, once the first commits, is a duplicate. If the
 * first rolls back, the second goes on.
 *
 * An event that is refused (invalid, or it names something that does not exist)
 * is not thrown to the caller. A failure receipt is written, so the same event id
 * is not tried again, and the result says `failed` and why.
 *
 * The caller needs `workforce.employee-sync.save`, which only an integration holds.
 * There is no HTTP route: how an external HRMS authenticates is decided later.
 */
export async function applyExternalEmploymentEvent(
  deps: WorkforceWriteDeps,
  raw: unknown,
): Promise<ExternalEventResult> {
  await assertCan(deps, SYNC);
  const parsed = externalEmploymentEventSchema.safeParse(raw);
  if (!parsed.success) {
    const key = keyOf(raw);
    const reason = summarise(fieldsFromIssues(parsed.error.issues));
    if (!key) {
      throw new WriteError(WriteErrorCode.invalid, 'The event has no source and event id.', {
        fields: fieldsFromIssues(parsed.error.issues),
      });
    }
    return recordFailure(deps, key, reason);
  }
  const event = parsed.data;
  const key: EventKey = { source: event.source, eventId: event.eventId, kind: event.kind };
  let refs: JoinedRefs | null = null;
  try {
    // Read before the write opens its transaction: org's reads take their own connection.
    if (event.kind === 'joined') {
      refs = await resolveJoined(deps, event);
    }
    return await runEvent(deps, event, refs);
  } catch (error) {
    if (error instanceof WriteError && refusal(error)) {
      return recordFailure(deps, key, failureText(error));
    }
    throw error;
  }
}

async function runEvent(
  deps: WorkforceWriteDeps,
  event: ExternalEmploymentEvent,
  refs: JoinedRefs | null,
): Promise<ExternalEventResult> {
  try {
    const result = await executeWrite(await writeCaller(deps), command(event, refs), event);
    return result.data as ExternalEventResult;
  } catch (error) {
    return replayOf(error);
  }
}

/** A replayed or raced event is a result, not an error. Anything else goes on. */
function replayOf(error: unknown): ExternalEventResult {
  if (error instanceof ReplayedEvent) {
    return error.receipt.outcome === 'failed'
      ? {
          outcome: 'failed',
          employeeId: null,
          reason: error.receipt.failure ?? 'The event was refused earlier.',
        }
      : { outcome: 'duplicate', employeeId: error.receipt.employeeId };
  }
  if (isConstraintViolation(error, RECEIPT_CONSTRAINT)) {
    return { outcome: 'duplicate', employeeId: null };
  }
  throw error;
}

function refusal(error: WriteError): boolean {
  return error.code === WriteErrorCode.invalid || error.code === WriteErrorCode.notFound;
}

function failureText(error: WriteError): string {
  return summarise(error.fields ?? [], error.message);
}

function summarise(
  fields: readonly { field: string; message: string }[],
  fallback = 'The event is not valid.',
): string {
  const text =
    fields.length > 0
      ? fields.map((item) => `${item.field}: ${item.message}`).join('; ')
      : fallback;
  return text.slice(0, MAX_FAILURE);
}

function keyOf(raw: unknown): EventKey | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const { source, eventId, kind } = record;
  if (
    typeof source !== 'string' ||
    source.length === 0 ||
    source === ownEmploymentSource ||
    typeof eventId !== 'string' ||
    eventId.length === 0 ||
    eventId.length > 200
  ) {
    return null;
  }
  return { source, eventId, kind: typeof kind === 'string' ? kind.slice(0, 40) : 'unknown' };
}

/** Write the failure receipt in its own transaction. */
async function recordFailure(
  deps: WorkforceWriteDeps,
  key: EventKey,
  reason: string,
): Promise<ExternalEventResult> {
  try {
    const result = await executeWrite(await writeCaller(deps), failureCommand(key, reason), {});
    return result.data as ExternalEventResult;
  } catch (error) {
    return replayOf(error);
  }
}

function failureCommand(key: EventKey, reason: string): WriteCommand<object, Outcome> {
  return {
    module: 'workforce',
    entity: 'external_event_receipt',
    permission: { kind: 'catalogue', key: SYNC },
    schema: z.object({}),
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const seen = await findReceipt(session.tx, key.source, key.eventId);
      if (seen) {
        throw new ReplayedEvent(seen);
      }
      const id = uuidv7();
      await insertReceipt(session.tx, {
        id,
        source: key.source,
        eventId: key.eventId,
        kind: key.kind,
        employeeId: null,
        outcome: 'failed',
        failure: reason,
        stamp: session.stamp,
      });
      return {
        id,
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.stamp.actorId,
        result: { outcome: 'failed', employeeId: null, reason },
        audit: [receiptRow(id, key, null, 'failed')],
      };
    },
    auditedRows: (_session, record) => record.audit,
    toData: (record) => record.result,
  };
}

function receiptRow(
  id: string,
  key: EventKey,
  branchId: string | null,
  outcome: 'applied' | 'failed',
): AuditedRow {
  return {
    entity: 'external_event_receipt',
    entityId: id,
    action: 'insert',
    branchId,
    fields: [
      { field: 'source', after: key.source },
      { field: 'event_id', after: key.eventId },
      { field: 'kind', after: key.kind },
      { field: 'outcome', after: outcome },
    ],
  };
}

export interface PullSummary {
  readonly applied: number;
  readonly duplicates: number;
  readonly failed: readonly { eventId: string | null; reason: string }[];
  readonly next: string | null;
}

/**
 * Pull one batch from a source and apply each event. An event that is refused is
 * skipped and reported, so one bad event never holds the feed back.
 */
export async function pullEmploymentEvents(
  deps: WorkforceWriteDeps,
  source: EmploymentSource,
  cursor: string | null,
): Promise<PullSummary> {
  const batch = await source.pull(cursor);
  let applied = 0;
  let duplicates = 0;
  const failed: { eventId: string | null; reason: string }[] = [];
  for (const event of batch.events) {
    let result: ExternalEventResult;
    try {
      result = await applyExternalEmploymentEvent(deps, event);
    } catch (error) {
      // An event with no source and event id cannot be keyed or retried.
      if (error instanceof WriteError && refusal(error)) {
        failed.push({ eventId: null, reason: failureText(error) });
        continue;
      }
      throw error;
    }
    if (result.outcome === 'applied') {
      applied += 1;
    } else if (result.outcome === 'duplicate') {
      duplicates += 1;
    } else {
      failed.push({ eventId: keyOf(event)?.eventId ?? null, reason: result.reason ?? '' });
    }
  }
  return { applied, duplicates, failed, next: batch.next };
}

function command(
  event: ExternalEmploymentEvent,
  refs: JoinedRefs | null,
): WriteCommand<ExternalEmploymentEvent, Outcome> {
  return {
    module: 'workforce',
    entity: 'external_event_receipt',
    permission: { kind: 'catalogue', key: SYNC },
    schema: externalEmploymentEventSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const key: EventKey = { source: event.source, eventId: event.eventId, kind: event.kind };
      const seen = await findReceipt(session.tx, key.source, key.eventId);
      if (seen) {
        throw new ReplayedEvent(seen);
      }
      const receiptId = uuidv7();
      await insertReceipt(session.tx, {
        id: receiptId,
        ...key,
        employeeId: null,
        stamp: session.stamp,
      });
      const applied = await applyEvent(session.tx, session.input, session.stamp, refs);
      if (applied.employee) {
        await setReceiptEmployee(session.tx, receiptId, applied.employee.id, session.stamp);
      }
      return {
        id: receiptId,
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.stamp.actorId,
        result: { outcome: 'applied', employeeId: applied.employee?.id ?? null },
        audit: [
          receiptRow(receiptId, key, applied.employee?.homeBranchId ?? null, 'applied'),
          ...applied.audit,
        ],
      };
    },
    auditedRows: (_session, record) => record.audit,
    toData: (record) => record.result,
  };
}

interface Applied {
  employee: EmployeeRecord | null;
  audit: AuditedRow[];
}

async function applyEvent(
  tx: AppDatabase,
  event: ExternalEmploymentEvent,
  stamp: WriteStamp,
  refs: JoinedRefs | null,
): Promise<Applied> {
  switch (event.kind) {
    case 'joined':
      if (!refs) {
        throw new Error('A joined event is applied with its resolved branch.');
      }
      return joined(tx, event, stamp, refs);
    case 'profile_updated':
      return profileUpdated(tx, event, stamp);
    case 'status_changed':
      return statusChanged(tx, event, stamp);
    default: {
      const unknown: never = event;
      throw new Error(`Unknown employment event ${JSON.stringify(unknown)}.`);
    }
  }
}

async function requireEmployee(
  tx: AppDatabase,
  event: ExternalEmploymentEvent,
): Promise<EmployeeRecord> {
  const found = await findEmployeeByExternalRef(tx, event.source, event.externalRef);
  if (!found) {
    throw notFound();
  }
  return found;
}

/**
 * The branch and its company, as a screen would check them: both must exist in
 * the caller's scope, the branch must belong to the named company, and both must
 * be active.
 */
async function resolveJoined(
  deps: WorkforceWriteDeps,
  event: Extract<ExternalEmploymentEvent, { kind: 'joined' }>,
): Promise<JoinedRefs> {
  const org = orgCaller(deps);
  const branch = await readBranchByCode(org, event.branchCode);
  if (!branch) {
    throw invalidField('branchCode', 'Choose a home branch.');
  }
  if (branch.companyCode.toLowerCase() !== event.companyCode.toLowerCase()) {
    throw invalidField('branchCode', 'The home branch does not belong to this company.');
  }
  if (!branch.active) {
    throw invalidField('branchCode', 'The home branch is inactive.');
  }
  let active: boolean;
  try {
    active = (await readCompany(org, branch.companyId)).active;
  } catch (error) {
    if (error instanceof ScopedRecordNotFoundError) {
      throw invalidField('companyCode', 'Choose a company.');
    }
    throw error;
  }
  if (!active) {
    throw invalidField('companyCode', 'The company is inactive.');
  }
  return { branchId: branch.id, companyId: branch.companyId };
}

async function joined(
  tx: AppDatabase,
  event: Extract<ExternalEmploymentEvent, { kind: 'joined' }>,
  stamp: WriteStamp,
  refs: JoinedRefs,
): Promise<Applied> {
  if (await findEmployeeByExternalRef(tx, event.source, event.externalRef)) {
    throw fromRule(new WorkforceRuleError('An employee with this reference already exists.'));
  }
  if (await findEmployeeByCode(tx, event.code)) {
    throw invalidField('code', 'Already exists');
  }
  let row: EmployeeRecord;
  try {
    row = await insertEmployee(tx, {
      id: uuidv7(),
      code: event.code,
      fullName: event.fullName.trim(),
      designation: event.designation.trim(),
      dateOfJoining: event.dateOfJoining,
      workEmail: event.workEmail,
      mobile: event.mobile,
      companyId: refs.companyId,
      homeBranchId: refs.branchId,
      source: event.source,
      externalRef: event.externalRef,
      stamp,
    });
  } catch (error) {
    if (isConstraintViolation(error, 'employee_tenant_code_lower_uidx')) {
      throw invalidField('code', 'Already exists');
    }
    throw error;
  }
  return { employee: row, audit: [employeeRow(null, row, 'insert')] };
}

async function profileUpdated(
  tx: AppDatabase,
  event: Extract<ExternalEmploymentEvent, { kind: 'profile_updated' }>,
  stamp: WriteStamp,
): Promise<Applied> {
  const current = await requireEmployee(tx, event);
  const next = {
    fullName: event.fullName?.trim() ?? current.fullName,
    designation: event.designation?.trim() ?? current.designation,
    dateOfJoining: current.dateOfJoining,
    workEmail: event.workEmail === undefined ? current.workEmail : event.workEmail,
    mobile: event.mobile === undefined ? current.mobile : event.mobile,
    companyId: current.companyId,
    homeBranchId: current.homeBranchId,
  };
  const row = await updateEmployeeProfile(tx, current, next, {
    ...stamp,
    version: current.version + 1,
  });
  if (row === 'conflict') {
    throw new WriteError(
      WriteErrorCode.conflict,
      'The employee changed while the event was applied.',
    );
  }
  return { employee: row, audit: [employeeRow(current, row, 'update')] };
}

async function statusChanged(
  tx: AppDatabase,
  event: Extract<ExternalEmploymentEvent, { kind: 'status_changed' }>,
  stamp: WriteStamp,
): Promise<Applied> {
  const current = await requireEmployee(tx, event);
  if (current.status === event.status) {
    return { employee: current, audit: [] };
  }
  const {
    employee,
    event: outbox,
    superseded,
  } = await changeStatus(
    tx,
    current,
    {
      status: event.status,
      reason: event.reason.trim(),
      effectiveOn: event.effectiveOn,
      trigger: 'external',
    },
    stamp,
  );
  return {
    employee,
    audit: [
      employeeRow(current, employee, 'update'),
      eventRow(outbox, employee.homeBranchId),
      ...(superseded
        ? [separationRow(superseded.before, superseded.after, employee.homeBranchId, 'update')]
        : []),
    ],
  };
}
