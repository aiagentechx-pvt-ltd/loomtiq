import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { z } from 'zod';
import {
  employeeAccessRequestSchema,
  cancelAccessRequestSchema,
  employeeSchema,
  requestAccessSchema,
  type AccessRequestData,
  type CancelAccessRequestInput,
  type EmployeeData,
  type RequestAccessInput,
} from '@loomtiq/contracts';
import { accessRequestApprove, employeeEdit } from '../domain/permissions';
import {
  WorkforceRuleError,
  assertAccessRequestOpen,
  assertAccessRequestable,
  accessRequestEmployeeInactive,
} from '../domain/rules';
import {
  closeAccessRequest,
  findAccessRequest,
  findOpenAccessRequest,
  findVisibleEmployeeById,
  findVisibleEmployeeByCode,
  insertAccessRequest,
  listAccessRequests as listRequestRows,
  listOpenAccessRequests as listOpenRows,
  type AccessRequestRecord,
  type EmployeeRecord,
} from '../infra/repository';
import { accessRequestRow } from './audit';
import { writeCaller, type WorkforceCaller, type WorkforceWriteDeps } from './deps';
import { enforce, fromRule, isConstraintViolation, notFound } from './errors';
import { readEmployeeByCode } from './employee';
import { accessRequestData } from './view';

const EDIT = permissionKey(employeeEdit);
const APPROVE = permissionKey(accessRequestApprove);
const ONE_OPEN = 'access_request_one_open_uidx';

interface RequestSubject extends AccessRequestRecord {
  employee: EmployeeRecord;
}

async function reread(deps: WorkforceCaller, code: string): Promise<{ data: EmployeeData }> {
  const data = await readEmployeeByCode(deps, code);
  if (!data) {
    throw notFound();
  }
  return { data: employeeSchema.parse(data) };
}

/**
 * Record that an employee needs ERP access. Fulfilment is the access module's
 * job, against the customer's plan seats.
 */
export async function requestAccess(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), requestCommand(code), body);
  return reread(deps, code);
}

export async function cancelAccessRequest(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), cancelCommand(code), body);
  return reread(deps, code);
}

export interface OpenAccessRequest {
  readonly id: string;
  readonly version: number;
  readonly employeeId: string;
  readonly employeeCode: string;
  readonly employeeName: string;
  readonly employeeStatus: 'active' | 'inactive';
  readonly note: string;
  readonly requestedBy: string;
  readonly requestedAt: string;
}

/**
 * Open requests, oldest first, for the access module to work through. Read
 * under the caller's scope: a request for an employee outside it is not listed.
 */
export async function listOpenAccessRequests(
  caller: WorkforceCaller,
  limit = 100,
): Promise<OpenAccessRequest[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const requests = await listOpenRows(tx, limit);
    const out: OpenAccessRequest[] = [];
    for (const request of requests) {
      // Only employees of the caller's branches. The rest read as absent.
      const employee = await findVisibleEmployeeById(tx, request.employeeId);
      if (!employee) {
        continue;
      }
      out.push({
        id: request.id,
        version: request.version,
        employeeId: employee.id,
        employeeCode: employee.code,
        employeeName: employee.fullName,
        employeeStatus: employee.status,
        note: request.note,
        requestedBy: request.requestedBy,
        requestedAt: request.requestedAt.toISOString(),
      });
    }
    return out;
  });
}

/** A request in any state with the employee it is for, as the access module shows it. */
export interface AccessRequestView {
  readonly id: string;
  readonly version: number;
  readonly state: 'open' | 'fulfilled' | 'cancelled';
  readonly employee: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly designation: string;
    readonly companyId: string;
    readonly homeBranchId: string;
    readonly status: 'active' | 'inactive';
  };
  /** Null when the request carries no note. */
  readonly note: string | null;
  /** The id of who asked. The access module turns it into a display name. */
  readonly requestedBy: string;
  readonly requestedAt: string;
}

function requestView(request: AccessRequestRecord, employee: EmployeeRecord): AccessRequestView {
  return {
    id: request.id,
    version: request.version,
    state: request.state,
    employee: {
      id: employee.id,
      code: employee.code,
      name: employee.fullName,
      designation: employee.designation,
      companyId: employee.companyId,
      homeBranchId: employee.homeBranchId,
      status: employee.status,
    },
    note: request.note.trim() === '' ? null : request.note,
    requestedBy: request.requestedBy,
    requestedAt: request.requestedAt.toISOString(),
  };
}

/**
 * Requests in one state (or `all`), under the caller's scope: a request for an employee whose home
 * branch is outside it is not listed. Open requests come oldest first, the others newest first.
 */
export async function listAccessRequestViews(
  caller: WorkforceCaller,
  query: { status: 'open' | 'fulfilled' | 'cancelled' | 'all'; limit?: number },
): Promise<AccessRequestView[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const requests = await listRequestRows(
      tx,
      query.status === 'all' ? null : query.status,
      query.limit ?? 200,
    );
    const out: AccessRequestView[] = [];
    for (const request of requests) {
      const employee = await findVisibleEmployeeById(tx, request.employeeId);
      if (employee) {
        out.push(requestView(request, employee));
      }
    }
    return out;
  });
}

/** One request in any state, or null when it is absent or its employee is outside the caller's scope. */
export async function readAccessRequestView(
  caller: WorkforceCaller,
  requestId: string,
): Promise<AccessRequestView | null> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const request = await findAccessRequest(tx, requestId);
    if (!request) {
      return null;
    }
    const employee = await findVisibleEmployeeById(tx, request.employeeId);
    return employee ? requestView(request, employee) : null;
  });
}

const fulfilSchema = z.object({ version: z.number().int().positive() });

/**
 * Mark an open request fulfilled. Called by the access module after it has
 * given the employee access. The caller needs `workforce.access-request.approve` and the
 * employee's home branch in scope. An inactive employee cannot be given access,
 * so the request stays open.
 */
export async function fulfilAccessRequest(
  deps: WorkforceWriteDeps,
  requestId: string,
  body: unknown,
): Promise<{ data: AccessRequestData }> {
  const result = await executeWrite(await writeCaller(deps), fulfilCommand(requestId), body);
  return { data: employeeAccessRequestSchema.parse(result.data) };
}

function subjectData(record: RequestSubject): unknown {
  return accessRequestData(record, record.requestedBy);
}

function requestCommand(code: string): WriteCommand<RequestAccessInput, RequestSubject> {
  return {
    module: 'workforce',
    entity: 'access_request',
    permission: { kind: 'catalogue', key: EDIT },
    schema: requestAccessSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const employee = await findVisibleEmployeeByCode(session.tx, code);
      if (!employee) {
        throw notFound();
      }
      const open = await findOpenAccessRequest(session.tx, employee.id);
      enforce(() => assertAccessRequestable(employee.status, open !== null));
      try {
        const row = await insertAccessRequest(session.tx, {
          id: uuidv7(),
          employeeId: employee.id,
          note: session.input.note.trim(),
          stamp: session.stamp,
        });
        return { ...row, employee };
      } catch (error) {
        if (isConstraintViolation(error, ONE_OPEN)) {
          throw fromRule(new WorkforceRuleError('Access has already been requested for this employee.'));
        }
        throw error;
      }
    },
    auditedRows: (_session, record) => [
      accessRequestRow(null, record, record.employee.homeBranchId, 'insert'),
    ],
    toData: subjectData,
    branchId: (record) => record.employee.homeBranchId,
  };
}

async function loadOpen(tx: AppDatabase, code: string): Promise<RequestSubject | null> {
  const employee = await findVisibleEmployeeByCode(tx, code);
  if (!employee) {
    return null;
  }
  const open = await findOpenAccessRequest(tx, employee.id);
  return open ? { ...open, employee } : null;
}

function cancelCommand(code: string): WriteCommand<CancelAccessRequestInput, RequestSubject> {
  return {
    module: 'workforce',
    entity: 'access_request',
    permission: { kind: 'catalogue', key: EDIT },
    schema: cancelAccessRequestSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadOpen(tx, code),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertAccessRequestOpen(existing.state));
      const row = await closeAccessRequest(session.tx, existing, 'cancelled', session.stamp);
      if (row === 'conflict') {
        return 'conflict';
      }
      return { ...row, employee: existing.employee };
    },
    auditedRows: (session, record) => [
      accessRequestRow(session.existing, record, record.employee.homeBranchId, 'update'),
    ],
    toData: subjectData,
    branchId: (record) => record.employee.homeBranchId,
  };
}

function fulfilCommand(requestId: string): WriteCommand<{ version: number }, RequestSubject> {
  return {
    module: 'workforce',
    entity: 'access_request',
    permission: { kind: 'catalogue', key: APPROVE },
    schema: fulfilSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const request = await findAccessRequest(tx, requestId);
      if (!request) {
        return null;
      }
      const employee = await findVisibleEmployeeById(tx, request.employeeId);
      return employee ? { ...request, employee } : null;
    },
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertAccessRequestOpen(existing.state));
      if (existing.employee.status !== 'active') {
        throw fromRule(new WorkforceRuleError(accessRequestEmployeeInactive));
      }
      const row = await closeAccessRequest(session.tx, existing, 'fulfilled', session.stamp);
      if (row === 'conflict') {
        return 'conflict';
      }
      return { ...row, employee: existing.employee };
    },
    auditedRows: (session, record) => [
      accessRequestRow(session.existing, record, record.employee.homeBranchId, 'update'),
    ],
    toData: subjectData,
    branchId: (record) => record.employee.homeBranchId,
  };
}
