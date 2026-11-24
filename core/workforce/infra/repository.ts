import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { readSessionSetting, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type {
  AccessRequestState,
  EmployeeStatus,
  FnfStatus,
  SeparationReason,
  SeparationState,
  StatusChangeTrigger,
} from '@loomtiq/contracts';
import {
  accessRequest,
  employee,
  employmentEvent,
  externalEventReceipt,
  separation,
} from './schema';

interface RowStamp {
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface EmployeeRecord extends RowStamp {
  id: string;
  tenantId: string;
  code: string;
  fullName: string;
  designation: string;
  dateOfJoining: string;
  workEmail: string | null;
  mobile: string | null;
  companyId: string;
  homeBranchId: string;
  status: EmployeeStatus;
  statusReason: string | null;
  statusEffectiveOn: string | null;
  source: string;
  externalRef: string | null;
}

export interface SeparationRecord extends RowStamp {
  id: string;
  tenantId: string;
  employeeId: string;
  lastWorkingDay: string;
  reason: SeparationReason;
  remarks: string;
  state: SeparationState;
  approvedBy: string | null;
  approvedAt: Date | null;
  fnfStatus: FnfStatus;
  fnfSettledOn: string | null;
  fnfReference: string | null;
  supersededAt: Date | null;
}

export interface AccessRequestRecord extends RowStamp {
  id: string;
  tenantId: string;
  employeeId: string;
  requestedBy: string;
  requestedAt: Date;
  note: string;
  state: AccessRequestState;
  closedBy: string | null;
  closedAt: Date | null;
}

export interface EmploymentEventRecord extends RowStamp {
  id: string;
  tenantId: string;
  employeeId: string;
  fromStatus: EmployeeStatus;
  toStatus: EmployeeStatus;
  reason: string;
  effectiveOn: string;
  trigger: StatusChangeTrigger;
  processedAt: Date | null;
}

export interface ReceiptRecord {
  id: string;
  source: string;
  eventId: string;
  kind: string;
  employeeId: string | null;
  outcome: 'applied' | 'failed';
  failure: string | null;
}

export interface EmployeeListQuery {
  status: EmployeeStatus;
  search: string;
  page: number;
  pageSize: number;
  sortField: 'code' | 'fullName' | 'designation';
  sortDirection: 'asc' | 'desc';
  fnfStatus?: FnfStatus;
  accessRequested?: boolean;
  companyId?: string;
  homeBranchId?: string;
}

export interface EmployeeListRow {
  employee: EmployeeRecord;
  separation: SeparationRecord | null;
  accessRequest: AccessRequestRecord | null;
}

export interface EmployeeListResult {
  rows: readonly EmployeeListRow[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

// ---- employee ----

export async function findEmployeeById(
  tx: AppDatabase,
  id: string,
): Promise<EmployeeRecord | null> {
  const rows = await tx.select().from(employee).where(eq(employee.id, id)).limit(1);
  const row = rows[0];
  return row ? toEmployee(row) : null;
}

/** Case-insensitive code match inside the caller's tenant. RLS limits the tenant. */
export async function findEmployeeByCode(
  tx: AppDatabase,
  code: string,
): Promise<EmployeeRecord | null> {
  const rows = await tx
    .select()
    .from(employee)
    .where(sql`lower(${employee.code}) = lower(${code})`)
    .limit(1);
  const row = rows[0];
  return row ? toEmployee(row) : null;
}

/** Employees whose code matches any of these, ignoring case. RLS limits the tenant. */
export async function findEmployeesByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<EmployeeRecord[]> {
  if (codes.length === 0) {
    return [];
  }
  const keys = [...new Set(codes.map((code) => code.toLowerCase()))];
  const rows = await tx
    .select()
    .from(employee)
    .where(inArray(sql`lower(${employee.code})`, keys));
  return rows.map(toEmployee);
}

export async function findEmployeeByExternalRef(
  tx: AppDatabase,
  source: string,
  externalRef: string,
): Promise<EmployeeRecord | null> {
  const rows = await tx
    .select()
    .from(employee)
    .where(and(eq(employee.source, source), eq(employee.externalRef, externalRef)))
    .limit(1);
  const row = rows[0];
  return row ? toEmployee(row) : null;
}

export async function findVisibleEmployeeById(
  tx: AppDatabase,
  id: string,
): Promise<EmployeeRecord | null> {
  const row = await findEmployeeById(tx, id);
  if (!row) {
    return null;
  }
  const branchIds = await sessionBranchIds(tx);
  return branchIds.includes(row.homeBranchId) ? row : null;
}

/** Hide an employee whose home branch the session branch list does not include. */
export async function findVisibleEmployeeByCode(
  tx: AppDatabase,
  code: string,
): Promise<EmployeeRecord | null> {
  const row = await findEmployeeByCode(tx, code);
  if (!row) {
    return null;
  }
  const branchIds = await sessionBranchIds(tx);
  return branchIds.includes(row.homeBranchId) ? row : null;
}

export async function insertEmployee(
  tx: AppDatabase,
  input: {
    id: string;
    code: string;
    fullName: string;
    designation: string;
    dateOfJoining: string;
    workEmail: string | null;
    mobile: string | null;
    companyId: string;
    homeBranchId: string;
    source: string;
    externalRef: string | null;
    stamp: WriteStamp;
  },
): Promise<EmployeeRecord> {
  await tx.insert(employee).values({
    id: input.id,
    ...stampInsert(input.stamp),
    code: input.code,
    fullName: input.fullName,
    designation: input.designation,
    dateOfJoining: input.dateOfJoining,
    workEmail: input.workEmail,
    mobile: input.mobile,
    companyId: input.companyId,
    homeBranchId: input.homeBranchId,
    status: 'active',
    source: input.source,
    externalRef: input.externalRef,
  });
  const created = await findEmployeeById(tx, input.id);
  if (!created) {
    throw new Error('The employee row was not visible after insert.');
  }
  return created;
}

export async function updateEmployeeProfile(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: {
    fullName: string;
    designation: string;
    dateOfJoining: string;
    workEmail: string | null;
    mobile: string | null;
    companyId: string;
    homeBranchId: string;
  },
  stamp: WriteStamp,
): Promise<EmployeeRecord | 'conflict'> {
  const updated = await tx
    .update(employee)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(employee.id, current.id), eq(employee.version, current.version)))
    .returning({ id: employee.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findEmployeeById(tx, current.id)) ?? 'conflict';
}

export async function updateEmployeeStatus(
  tx: AppDatabase,
  current: { id: string; version: number },
  change: { status: EmployeeStatus; reason: string; effectiveOn: string },
  stamp: WriteStamp,
): Promise<EmployeeRecord | 'conflict'> {
  const updated = await tx
    .update(employee)
    .set({
      status: change.status,
      statusReason: change.reason,
      statusEffectiveOn: change.effectiveOn,
      ...stampUpdate(stamp),
    })
    .where(and(eq(employee.id, current.id), eq(employee.version, current.version)))
    .returning({ id: employee.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findEmployeeById(tx, current.id)) ?? 'conflict';
}

export async function listVisibleEmployees(
  tx: AppDatabase,
  query: EmployeeListQuery,
): Promise<EmployeeListResult> {
  const branchIds = await sessionBranchIds(tx);
  if (branchIds.length === 0) {
    return { rows: [], total: 0, activeCount: 0, inactiveCount: 0 };
  }
  const shared = and(
    inArray(employee.homeBranchId, branchIds),
    query.companyId ? eq(employee.companyId, query.companyId) : undefined,
    query.homeBranchId ? eq(employee.homeBranchId, query.homeBranchId) : undefined,
    searchFilter(query.search),
    query.fnfStatus
      ? exists(
          tx
            .select({ one: sql`1` })
            .from(separation)
            .where(
              and(
                eq(separation.employeeId, employee.id),
                isNull(separation.supersededAt),
                eq(separation.fnfStatus, query.fnfStatus),
              ),
            ),
        )
      : undefined,
    query.accessRequested === undefined ? undefined : openRequestExists(tx, query.accessRequested),
  );
  const totals = await tx
    .select({ status: employee.status, total: count() })
    .from(employee)
    .where(shared)
    .groupBy(employee.status);
  let activeCount = 0;
  let inactiveCount = 0;
  for (const row of totals) {
    if (row.status === 'active') {
      activeCount = Number(row.total);
    } else {
      inactiveCount = Number(row.total);
    }
  }
  const direction = query.sortDirection === 'desc' ? desc : asc;
  const page = await tx
    .select()
    .from(employee)
    .where(and(shared, eq(employee.status, query.status)))
    .orderBy(direction(sortColumn(query.sortField)), asc(employee.code))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const ids = page.map((row) => row.id);
  const separations = ids.length
    ? await tx
        .select()
        .from(separation)
        .where(and(inArray(separation.employeeId, ids), isNull(separation.supersededAt)))
    : [];
  const requests = ids.length
    ? await tx
        .select()
        .from(accessRequest)
        .where(inArray(accessRequest.employeeId, ids))
        .orderBy(desc(accessRequest.requestedAt))
    : [];
  return {
    rows: page.map((row) => {
      const requestsOfEmployee = requests.filter((item) => item.employeeId === row.id);
      const picked =
        requestsOfEmployee.find((item) => item.state === 'open') ?? requestsOfEmployee[0];
      const sep = separations.find((item) => item.employeeId === row.id);
      return {
        employee: toEmployee(row),
        separation: sep ? toSeparation(sep) : null,
        accessRequest: picked ? toAccessRequest(picked) : null,
      };
    }),
    total: query.status === 'active' ? activeCount : inactiveCount,
    activeCount,
    inactiveCount,
  };
}

function openRequestExists(tx: AppDatabase, wanted: boolean): SQL {
  const open = exists(
    tx
      .select({ one: sql`1` })
      .from(accessRequest)
      .where(and(eq(accessRequest.employeeId, employee.id), eq(accessRequest.state, 'open'))),
  );
  return wanted ? open : sql`not ${open}`;
}

function sortColumn(field: EmployeeListQuery['sortField']): SQL {
  if (field === 'fullName') {
    return sql`${employee.fullName}`;
  }
  if (field === 'designation') {
    return sql`${employee.designation}`;
  }
  return sql`${employee.code}`;
}

function searchFilter(search: string): SQL | undefined {
  const text = search.trim();
  if (text.length === 0) {
    return undefined;
  }
  const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  return or(
    sql`${employee.code} ilike ${pattern} escape '\\'`,
    sql`${employee.fullName} ilike ${pattern} escape '\\'`,
    sql`${employee.designation} ilike ${pattern} escape '\\'`,
  );
}

async function sessionBranchIds(tx: AppDatabase): Promise<string[]> {
  const raw = await readSessionSetting(tx, 'app.branch_ids');
  if (!raw) {
    return [];
  }
  return raw.split(',').filter((id) => id.length > 0);
}

// ---- separation ----

/** The current separation: the one a rehire has not superseded. */
export async function findSeparationByEmployee(
  tx: AppDatabase,
  employeeId: string,
): Promise<SeparationRecord | null> {
  const rows = await tx
    .select()
    .from(separation)
    .where(and(eq(separation.employeeId, employeeId), isNull(separation.supersededAt)))
    .limit(1);
  const row = rows[0];
  return row ? toSeparation(row) : null;
}

export async function findSeparationById(
  tx: AppDatabase,
  id: string,
): Promise<SeparationRecord | null> {
  const rows = await tx.select().from(separation).where(eq(separation.id, id)).limit(1);
  const row = rows[0];
  return row ? toSeparation(row) : null;
}

export async function insertSeparation(
  tx: AppDatabase,
  input: {
    id: string;
    employeeId: string;
    lastWorkingDay: string;
    reason: SeparationReason;
    remarks: string;
    fnfStatus: FnfStatus;
    stamp: WriteStamp;
  },
): Promise<SeparationRecord> {
  await tx.insert(separation).values({
    id: input.id,
    ...stampInsert(input.stamp),
    employeeId: input.employeeId,
    lastWorkingDay: input.lastWorkingDay,
    reason: input.reason,
    remarks: input.remarks,
    state: 'draft',
    fnfStatus: input.fnfStatus,
  });
  const created = await findSeparationById(tx, input.id);
  if (!created) {
    throw new Error('The separation row was not visible after insert.');
  }
  return created;
}

export async function updateSeparationDraft(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: {
    lastWorkingDay: string;
    reason: SeparationReason;
    remarks: string;
    fnfStatus: FnfStatus;
  },
  stamp: WriteStamp,
): Promise<SeparationRecord | 'conflict'> {
  const updated = await tx
    .update(separation)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(separation.id, current.id), eq(separation.version, current.version)))
    .returning({ id: separation.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findSeparationById(tx, current.id)) ?? 'conflict';
}

export async function approveSeparationRow(
  tx: AppDatabase,
  current: { id: string; version: number },
  approvedBy: string,
  stamp: WriteStamp,
): Promise<SeparationRecord | 'conflict'> {
  const updated = await tx
    .update(separation)
    .set({
      state: 'approved',
      approvedBy,
      approvedAt: stamp.at,
      ...stampUpdate(stamp),
    })
    .where(and(eq(separation.id, current.id), eq(separation.version, current.version)))
    .returning({ id: separation.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findSeparationById(tx, current.id)) ?? 'conflict';
}

/** Mark the separation as superseded by a rehire. It stays as history. */
export async function supersedeSeparation(
  tx: AppDatabase,
  current: { id: string; version: number },
  stamp: WriteStamp,
): Promise<SeparationRecord | 'conflict'> {
  const updated = await tx
    .update(separation)
    .set({ supersededAt: stamp.at, ...stampUpdate(stamp) })
    .where(
      and(
        eq(separation.id, current.id),
        eq(separation.version, current.version),
        isNull(separation.supersededAt),
      ),
    )
    .returning({ id: separation.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findSeparationById(tx, current.id)) ?? 'conflict';
}

export async function settleFnfRow(
  tx: AppDatabase,
  current: { id: string; version: number },
  settlement: { settledOn: string; reference: string },
  stamp: WriteStamp,
): Promise<SeparationRecord | 'conflict'> {
  const updated = await tx
    .update(separation)
    .set({
      fnfStatus: 'settled',
      fnfSettledOn: settlement.settledOn,
      fnfReference: settlement.reference,
      ...stampUpdate(stamp),
    })
    .where(and(eq(separation.id, current.id), eq(separation.version, current.version)))
    .returning({ id: separation.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findSeparationById(tx, current.id)) ?? 'conflict';
}

// ---- employment events (the outbox) ----

export async function insertEmploymentEvent(
  tx: AppDatabase,
  input: {
    id: string;
    employeeId: string;
    fromStatus: EmployeeStatus;
    toStatus: EmployeeStatus;
    reason: string;
    effectiveOn: string;
    trigger: StatusChangeTrigger;
    stamp: WriteStamp;
  },
): Promise<EmploymentEventRecord> {
  await tx.insert(employmentEvent).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    employeeId: input.employeeId,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    reason: input.reason,
    effectiveOn: input.effectiveOn,
    trigger: input.trigger,
  });
  const created = await findEmploymentEvent(tx, input.id);
  if (!created) {
    throw new Error('The employment event row was not visible after insert.');
  }
  return created;
}

export async function findEmploymentEvent(
  tx: AppDatabase,
  id: string,
): Promise<EmploymentEventRecord | null> {
  const rows = await tx.select().from(employmentEvent).where(eq(employmentEvent.id, id)).limit(1);
  const row = rows[0];
  return row ? toEvent(row) : null;
}

export async function listEmploymentEvents(
  tx: AppDatabase,
  options: { employeeId?: string; unprocessedOnly: boolean; limit: number },
): Promise<EmploymentEventRecord[]> {
  const rows = await tx
    .select()
    .from(employmentEvent)
    .where(
      and(
        options.employeeId ? eq(employmentEvent.employeeId, options.employeeId) : undefined,
        options.unprocessedOnly ? isNull(employmentEvent.processedAt) : undefined,
      ),
    )
    .orderBy(asc(employmentEvent.createdAt), asc(employmentEvent.id))
    .limit(options.limit);
  return rows.map(toEvent);
}

/**
 * Lock unprocessed events for this transaction and skip rows another consumer
 * already holds, so two consumers never take the same event. Oldest first.
 */
export async function claimUnprocessedEvents(
  tx: AppDatabase,
  options: { limit: number; excludeIds: readonly string[] },
): Promise<EmploymentEventRecord[]> {
  const rows = await tx
    .select()
    .from(employmentEvent)
    .where(
      and(
        isNull(employmentEvent.processedAt),
        options.excludeIds.length > 0
          ? notInArray(employmentEvent.id, [...options.excludeIds])
          : undefined,
      ),
    )
    .orderBy(asc(employmentEvent.createdAt), asc(employmentEvent.id))
    .limit(options.limit)
    .for('update', { skipLocked: true });
  return rows.map(toEvent);
}

/** True when the tenant has at least one employee row. */
export async function anyEmployeeExists(tx: AppDatabase): Promise<boolean> {
  const rows = await tx.select({ id: employee.id }).from(employee).limit(1);
  return rows.length > 0;
}

/** The only update an event row takes. A second call finds `processed_at` set and returns `conflict`. */
export async function markEmploymentEventProcessed(
  tx: AppDatabase,
  current: { id: string; version: number },
  stamp: WriteStamp,
): Promise<EmploymentEventRecord | 'conflict'> {
  const updated = await tx
    .update(employmentEvent)
    .set({ processedAt: stamp.at, ...stampUpdate(stamp) })
    .where(
      and(
        eq(employmentEvent.id, current.id),
        eq(employmentEvent.version, current.version),
        isNull(employmentEvent.processedAt),
      ),
    )
    .returning({ id: employmentEvent.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findEmploymentEvent(tx, current.id)) ?? 'conflict';
}

// ---- access requests ----

export async function findAccessRequest(
  tx: AppDatabase,
  id: string,
): Promise<AccessRequestRecord | null> {
  const rows = await tx.select().from(accessRequest).where(eq(accessRequest.id, id)).limit(1);
  const row = rows[0];
  return row ? toAccessRequest(row) : null;
}

export async function findOpenAccessRequest(
  tx: AppDatabase,
  employeeId: string,
): Promise<AccessRequestRecord | null> {
  const rows = await tx
    .select()
    .from(accessRequest)
    .where(and(eq(accessRequest.employeeId, employeeId), eq(accessRequest.state, 'open')))
    .limit(1);
  const row = rows[0];
  return row ? toAccessRequest(row) : null;
}

export async function findLatestAccessRequest(
  tx: AppDatabase,
  employeeId: string,
): Promise<AccessRequestRecord | null> {
  const rows = await tx
    .select()
    .from(accessRequest)
    .where(eq(accessRequest.employeeId, employeeId))
    .orderBy(desc(accessRequest.requestedAt), desc(accessRequest.id))
    .limit(1);
  const row = rows[0];
  return row ? toAccessRequest(row) : null;
}

export async function listOpenAccessRequests(
  tx: AppDatabase,
  limit: number,
): Promise<AccessRequestRecord[]> {
  const rows = await tx
    .select()
    .from(accessRequest)
    .where(eq(accessRequest.state, 'open'))
    .orderBy(asc(accessRequest.requestedAt), asc(accessRequest.id))
    .limit(limit);
  return rows.map(toAccessRequest);
}

/** Requests in any state, or one state, newest first. Open ones are listed oldest first by `listOpenAccessRequests`. */
export async function listAccessRequests(
  tx: AppDatabase,
  state: AccessRequestState | null,
  limit: number,
): Promise<AccessRequestRecord[]> {
  const rows = await tx
    .select()
    .from(accessRequest)
    .where(state === null ? undefined : eq(accessRequest.state, state))
    .orderBy(
      state === 'open' ? asc(accessRequest.requestedAt) : desc(accessRequest.requestedAt),
      asc(accessRequest.id),
    )
    .limit(limit);
  return rows.map(toAccessRequest);
}

export async function insertAccessRequest(
  tx: AppDatabase,
  input: { id: string; employeeId: string; note: string; stamp: WriteStamp },
): Promise<AccessRequestRecord> {
  await tx.insert(accessRequest).values({
    id: input.id,
    ...stampInsert(input.stamp),
    employeeId: input.employeeId,
    requestedBy: input.stamp.actorId,
    requestedAt: input.stamp.at,
    note: input.note,
    state: 'open',
  });
  const created = await findAccessRequest(tx, input.id);
  if (!created) {
    throw new Error('The access request row was not visible after insert.');
  }
  return created;
}

export async function closeAccessRequest(
  tx: AppDatabase,
  current: { id: string; version: number },
  state: 'fulfilled' | 'cancelled',
  stamp: WriteStamp,
): Promise<AccessRequestRecord | 'conflict'> {
  const updated = await tx
    .update(accessRequest)
    .set({ state, closedBy: stamp.actorId, closedAt: stamp.at, ...stampUpdate(stamp) })
    .where(
      and(
        eq(accessRequest.id, current.id),
        eq(accessRequest.version, current.version),
        eq(accessRequest.state, 'open'),
      ),
    )
    .returning({ id: accessRequest.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  return (await findAccessRequest(tx, current.id)) ?? 'conflict';
}

// ---- external event receipts ----

export async function findReceipt(
  tx: AppDatabase,
  source: string,
  eventId: string,
): Promise<ReceiptRecord | null> {
  const rows = await tx
    .select()
    .from(externalEventReceipt)
    .where(and(eq(externalEventReceipt.source, source), eq(externalEventReceipt.eventId, eventId)))
    .limit(1);
  const row = rows[0];
  return row
    ? {
        id: row.id,
        source: row.source,
        eventId: row.eventId,
        kind: row.kind,
        employeeId: row.employeeId,
        outcome: row.outcome === 'failed' ? 'failed' : 'applied',
        failure: row.failure,
      }
    : null;
}

export async function insertReceipt(
  tx: AppDatabase,
  input: {
    id: string;
    source: string;
    eventId: string;
    kind: string;
    employeeId: string | null;
    outcome?: 'applied' | 'failed';
    failure?: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(externalEventReceipt).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    source: input.source,
    eventId: input.eventId,
    kind: input.kind,
    employeeId: input.employeeId,
    outcome: input.outcome ?? 'applied',
    failure: input.failure ?? null,
  });
}

/** The receipt is written before the event is applied. It learns the employee once, after. */
export async function setReceiptEmployee(
  tx: AppDatabase,
  receiptId: string,
  employeeId: string,
  stamp: WriteStamp,
): Promise<void> {
  await tx
    .update(externalEventReceipt)
    .set({ employeeId, updatedBy: stamp.actorId, updatedAt: stamp.at, version: 2 })
    .where(eq(externalEventReceipt.id, receiptId));
}

// ---- mapping ----

function toEmployee(row: typeof employee.$inferSelect): EmployeeRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    code: row.code,
    fullName: row.fullName,
    designation: row.designation,
    dateOfJoining: row.dateOfJoining,
    workEmail: row.workEmail,
    mobile: row.mobile,
    companyId: row.companyId,
    homeBranchId: row.homeBranchId,
    status: row.status as EmployeeStatus,
    statusReason: row.statusReason,
    statusEffectiveOn: row.statusEffectiveOn,
    source: row.source,
    externalRef: row.externalRef,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toSeparation(row: typeof separation.$inferSelect): SeparationRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    employeeId: row.employeeId,
    lastWorkingDay: row.lastWorkingDay,
    reason: row.reason as SeparationReason,
    remarks: row.remarks,
    state: row.state as SeparationState,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    fnfStatus: row.fnfStatus as FnfStatus,
    fnfSettledOn: row.fnfSettledOn,
    fnfReference: row.fnfReference,
    supersededAt: row.supersededAt,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toAccessRequest(row: typeof accessRequest.$inferSelect): AccessRequestRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    employeeId: row.employeeId,
    requestedBy: row.requestedBy,
    requestedAt: row.requestedAt,
    note: row.note,
    state: row.state as AccessRequestState,
    closedBy: row.closedBy,
    closedAt: row.closedAt,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toEvent(row: typeof employmentEvent.$inferSelect): EmploymentEventRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    employeeId: row.employeeId,
    fromStatus: row.fromStatus as EmployeeStatus,
    toStatus: row.toStatus as EmployeeStatus,
    reason: row.reason,
    effectiveOn: row.effectiveOn,
    trigger: row.trigger as StatusChangeTrigger,
    processedAt: row.processedAt,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}
