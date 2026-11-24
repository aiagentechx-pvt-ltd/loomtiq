import type { AppDatabase } from '@loomtiq/db';
import { permissionKey } from '@loomtiq/auth';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { employmentEventEdit } from '../domain/permissions';
import { z } from 'zod';
import type { EmployeeStatus } from '@loomtiq/contracts';
import {
  anyEmployeeExists,
  claimUnprocessedEvents,
  findEmployeeByCode,
  findAccessRequest,
  findEmployeesByCodes,
  findEmployeeById,
  findEmploymentEvent,
  listEmploymentEvents,
  markEmploymentEventProcessed as markRow,
  type EmployeeRecord,
  type EmploymentEventRecord,
} from '../infra/repository';
import { writeCaller, type WorkforceWriteDeps } from './deps';
import { notFound } from './errors';

/** What other modules may know about an employee. */
export interface EmployeeSummary {
  readonly id: string;
  readonly code: string;
  readonly fullName: string;
  readonly designation: string;
  readonly workEmail: string | null;
  readonly status: EmployeeStatus;
  readonly companyId: string;
  readonly homeBranchId: string;
}

function summary(record: EmployeeRecord): EmployeeSummary {
  return {
    id: record.id,
    code: record.code,
    fullName: record.fullName,
    designation: record.designation,
    workEmail: record.workEmail,
    status: record.status,
    companyId: record.companyId,
    homeBranchId: record.homeBranchId,
  };
}

/**
 * The lookups below take a transaction that already carries the tenant
 * (`withScopedTransaction` or `withTenantTransaction`). They read under the
 * tenant's row-level security and do not narrow by branch: the access module
 * resolves a user from their employee code before it knows any scope.
 */
export async function findEmployeeSummaryByCode(
  tx: AppDatabase,
  code: string,
): Promise<EmployeeSummary | null> {
  const record = await findEmployeeByCode(tx, code);
  return record ? summary(record) : null;
}

/** The employees with these codes, any case, keyed by the lowercase code. One query. */
export async function findEmployeeSummariesByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<Map<string, EmployeeSummary>> {
  const found = await findEmployeesByCodes(tx, codes);
  return new Map(found.map((record) => [record.code.toLowerCase(), summary(record)]));
}

/**
 * The state of an access request, read on the caller's transaction, or null when there is none.
 * The access module re-reads it inside its own write to refuse a request cancelled a moment ago.
 */
export async function readAccessRequestState(
  tx: AppDatabase,
  requestId: string,
): Promise<'open' | 'fulfilled' | 'cancelled' | null> {
  return (await findAccessRequest(tx, requestId))?.state ?? null;
}

export async function findEmployeeSummaryById(
  tx: AppDatabase,
  id: string,
): Promise<EmployeeSummary | null> {
  const record = await findEmployeeById(tx, id);
  return record ? summary(record) : null;
}

/**
 * Whether this employee is active. A code or id that names no employee is not
 * active. The per-request session check calls this, so the next request after
 * a status change is refused without waiting for the outbox consumer.
 */
export async function isEmployeeActive(
  tx: AppDatabase,
  ref: { code: string } | { id: string },
): Promise<boolean> {
  const record =
    'code' in ref ? await findEmployeeByCode(tx, ref.code) : await findEmployeeById(tx, ref.id);
  return record?.status === 'active';
}

/**
 * What the session check needs to know about a sign-in code:
 * - `active` and `inactive`: the code names an employee.
 * - `unknown`: the tenant has employees and this code is not one of them.
 * - `no-master`: the tenant has no employees at all (development users, or a
 *   tenant that has not loaded its employee master yet).
 */
export type EmployeeAccessState = 'active' | 'inactive' | 'unknown' | 'no-master';

/**
 * One lookup by code on the unique `lower(code)` index. The second query runs
 * only when the code is not found.
 */
export async function employeeAccessState(
  tx: AppDatabase,
  code: string,
): Promise<EmployeeAccessState> {
  const record = await findEmployeeByCode(tx, code);
  if (record) {
    return record.status === 'active' ? 'active' : 'inactive';
  }
  return (await anyEmployeeExists(tx)) ? 'unknown' : 'no-master';
}

export interface EmploymentEventView {
  readonly id: string;
  readonly employeeId: string;
  readonly fromStatus: EmployeeStatus;
  readonly toStatus: EmployeeStatus;
  readonly reason: string;
  readonly effectiveOn: string;
  readonly trigger: EmploymentEventRecord['trigger'];
  readonly occurredAt: string;
  readonly processedAt: string | null;
}

function eventView(record: EmploymentEventRecord): EmploymentEventView {
  return {
    id: record.id,
    employeeId: record.employeeId,
    fromStatus: record.fromStatus,
    toStatus: record.toStatus,
    reason: record.reason,
    effectiveOn: record.effectiveOn,
    trigger: record.trigger,
    occurredAt: record.createdAt.toISOString(),
    processedAt: record.processedAt ? record.processedAt.toISOString() : null,
  };
}

/** The outbox reader, oldest first. A consumer asks for the unprocessed ones. */
export async function readEmploymentEvents(
  tx: AppDatabase,
  options: { employeeId?: string; unprocessedOnly?: boolean; limit?: number } = {},
): Promise<EmploymentEventView[]> {
  const records = await listEmploymentEvents(tx, {
    employeeId: options.employeeId,
    unprocessedOnly: options.unprocessedOnly ?? false,
    limit: options.limit ?? 100,
  });
  return records.map(eventView);
}

/**
 * Lock the oldest unprocessed events and skip those another consumer holds. The
 * locks last until the transaction ends, so the consumer does its work, and
 * marks the event processed, inside that transaction. `excludeIds` are events
 * this consumer already failed on, so one that keeps failing does not starve
 * the rest. It reads nothing else: the consumer knows which event it holds
 * before it looks the employee up (`findEmployeeSummaryById`), so an event whose
 * lookup fails is skipped like any other failure.
 */
export async function claimEmploymentEvents(
  tx: AppDatabase,
  options: { limit: number; excludeIds?: readonly string[] },
): Promise<EmploymentEventView[]> {
  const records = await claimUnprocessedEvents(tx, {
    limit: options.limit,
    excludeIds: options.excludeIds ?? [],
  });
  return records.map(eventView);
}

const processedSchema = z.object({});

/**
 * Set `processed_at` once, after the consumer has blocked the ERP user and
 * revoked IAM. The caller needs `workforce.employment-event.edit`, which no screen role
 * is given. A second call is refused as a conflict: the row is no longer at
 * version 1. Nothing else about an event can change: a
 * database trigger refuses it.
 */
export async function markEmploymentEventProcessed(
  deps: WorkforceWriteDeps,
  eventId: string,
): Promise<EmploymentEventView> {
  const result = await executeWrite(await writeCaller(deps), processCommand(eventId), {});
  return result.data as EmploymentEventView;
}

function processCommand(eventId: string): WriteCommand<object, EmploymentEventRecord> {
  return {
    module: 'workforce',
    entity: 'employment_event',
    permission: { kind: 'catalogue', key: permissionKey(employmentEventEdit) },
    schema: processedSchema,
    expectedVersion: () => 1,
    load: (tx) => findEmploymentEvent(tx, eventId),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        throw notFound();
      }
      return markRow(session.tx, existing, session.stamp);
    },
    auditedRows: (_session, record) => [
      {
        entity: 'employment_event',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'processed_at', before: null, after: record.processedAt?.toISOString() ?? null },
        ],
      },
    ],
    toData: eventView,
  };
}
