import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { executeWrite, type AuditedRow, type WriteCommand, type WriteStamp } from '@loomtiq/write';
import {
  approveSeparationSchema,
  employeeSchema,
  recordSeparationSchema,
  settleFnfSchema,
  updateSeparationSchema,
  type ApproveSeparationInput,
  type EmployeeData,
  type ExitPolicy,
  type RecordSeparationInput,
  type SettleFnfInput,
  type UpdateSeparationInput,
} from '@loomtiq/contracts';
import { decideExit, policyReason, type ExitTrigger } from '../domain/exit-policy';
import { separationApprove, separationSave } from '../domain/permissions';
import {
  WorkforceRuleError,
  assertFnfSettleable,
  assertSeparationApprovable,
  assertSeparationEditable,
  initialFnfStatus,
} from '../domain/rules';
import {
  approveSeparationRow,
  findSeparationByEmployee,
  findSeparationById,
  findVisibleEmployeeByCode,
  insertSeparation,
  settleFnfRow,
  updateSeparationDraft,
  type EmployeeRecord,
  type EmploymentEventRecord,
  type SeparationRecord,
} from '../infra/repository';
import { employeeRow, eventRow, separationRow } from './audit';
import { writeCaller, type WorkforceCaller, type WorkforceWriteDeps } from './deps';
import { enforce, fromRule, isConstraintViolation, notFound } from './errors';
import { exitPolicyFor } from './exit-policy';
import { changeStatus } from './status';
import { readEmployeeByCode } from './employee';

const SAVE = permissionKey(separationSave);
const APPROVE = permissionKey(separationApprove);
const ONE_CURRENT = 'separation_tenant_employee_current_uidx';

/**
 * A separation with its employee. After approval or settlement, `employeeAfter`
 * and `event` are set when the exit policy made the employee inactive.
 */
interface SeparationSubject extends SeparationRecord {
  employee: EmployeeRecord;
  exitPolicy: ExitPolicy;
  employeeAfter?: EmployeeRecord;
  event?: EmploymentEventRecord;
}

async function reread(deps: WorkforceCaller, code: string): Promise<{ data: EmployeeData }> {
  const data = await readEmployeeByCode(deps, code);
  if (!data) {
    throw notFound();
  }
  return { data: employeeSchema.parse(data) };
}

/** Record a separation as a draft. */
export async function recordSeparation(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), recordCommand(code), body);
  return reread(deps, code);
}

/** Change a draft. An approved separation does not change. */
export async function updateSeparation(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), updateCommand(deps, code), body);
  return reread(deps, code);
}

/** Approve the separation. The exit policy then decides whether the employee becomes inactive. */
export async function approveSeparation(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), approveCommand(deps, code), body);
  return reread(deps, code);
}

/** Record full-and-final settlement. The exit policy then decides whether the employee becomes inactive. */
export async function settleFnf(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  await executeWrite(await writeCaller(deps), settleCommand(deps, code), body);
  return reread(deps, code);
}

async function loadSubject(
  deps: WorkforceCaller,
  tx: AppDatabase,
  code: string,
  separationId?: string,
): Promise<SeparationSubject | null> {
  const employee = await findVisibleEmployeeByCode(tx, code);
  if (!employee) {
    return null;
  }
  const separation = separationId
    ? await findSeparationById(tx, separationId)
    : await findSeparationByEmployee(tx, employee.id);
  if (!separation || separation.employeeId !== employee.id) {
    return null;
  }
  const exitPolicy = await (deps.exitPolicy ?? exitPolicyFor)(tx, deps.auth.tenantId);
  return { ...separation, employee, exitPolicy };
}

/**
 * What a conflict shows the client. It is only the version: the separation is
 * not sent back on a failed write, because the caller may not be allowed to see it.
 */
function dataOf(record: SeparationSubject): unknown {
  return { version: record.version };
}

function rows(
  before: SeparationSubject | null,
  after: SeparationSubject,
  action: 'insert' | 'update',
): AuditedRow[] {
  const branch = after.employee.homeBranchId;
  const out: AuditedRow[] = [separationRow(before, after, branch, action)];
  if (after.employeeAfter && after.event) {
    out.push(employeeRow(after.employee, after.employeeAfter, 'update'));
    out.push(eventRow(after.event, branch));
  }
  return out;
}

function recordCommand(code: string): WriteCommand<RecordSeparationInput, SeparationSubject> {
  return {
    module: 'workforce',
    entity: 'separation',
    permission: { kind: 'catalogue', key: SAVE },
    schema: recordSeparationSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const employee = await findVisibleEmployeeByCode(session.tx, code);
      if (!employee) {
        throw notFound();
      }
      if (await findSeparationByEmployee(session.tx, employee.id)) {
        throw fromRule(new WorkforceRuleError('A separation is already recorded for this employee.'));
      }
      try {
        const row = await insertSeparation(session.tx, {
          id: uuidv7(),
          employeeId: employee.id,
          lastWorkingDay: session.input.lastWorkingDay,
          reason: session.input.reason,
          remarks: session.input.remarks.trim(),
          fnfStatus: initialFnfStatus(session.input.fnfApplicable),
          stamp: session.stamp,
        });
        return { ...row, employee, exitPolicy: 'manual' };
      } catch (error) {
        if (isConstraintViolation(error, ONE_CURRENT)) {
          throw fromRule(new WorkforceRuleError('A separation is already recorded for this employee.'));
        }
        throw error;
      }
    },
    auditedRows: (_session, record) => rows(null, record, 'insert'),
    toData: dataOf,
    branchId: (record) => record.employee.homeBranchId,
  };
}

function updateCommand(
  deps: WorkforceWriteDeps,
  code: string,
): WriteCommand<UpdateSeparationInput, SeparationSubject> {
  return {
    module: 'workforce',
    entity: 'separation',
    permission: { kind: 'catalogue', key: SAVE },
    schema: updateSeparationSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadSubject(deps, tx, code),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertSeparationEditable(existing));
      const row = await updateSeparationDraft(
        session.tx,
        existing,
        {
          lastWorkingDay: session.input.lastWorkingDay,
          reason: session.input.reason,
          remarks: session.input.remarks.trim(),
          fnfStatus: initialFnfStatus(session.input.fnfApplicable),
        },
        session.stamp,
      );
      if (row === 'conflict') {
        return 'conflict';
      }
      return { ...row, employee: existing.employee, exitPolicy: existing.exitPolicy };
    },
    auditedRows: (session, record) => rows(session.existing, record, 'update'),
    toData: dataOf,
    branchId: (record) => record.employee.homeBranchId,
  };
}

/** The policy's decision for this trigger, applied in the caller's transaction. */
async function applyPolicy(
  tx: AppDatabase,
  subject: SeparationSubject,
  trigger: ExitTrigger,
  effectiveOn: string,
  stamp: WriteStamp,
): Promise<Pick<SeparationSubject, 'employeeAfter' | 'event'>> {
  // A separation a rehire superseded is history. Recording on it never changes the status.
  if (subject.supersededAt !== null) {
    return {};
  }
  const decision = decideExit(subject.exitPolicy, trigger, subject.employee.status);
  if (!decision.makeInactive || !decision.trigger) {
    return {};
  }
  const { employee, event } = await changeStatus(
    tx,
    subject.employee,
    {
      status: 'inactive',
      reason: policyReason(trigger),
      effectiveOn,
      trigger: decision.trigger,
    },
    stamp,
  );
  return { employeeAfter: employee, event };
}

function approveCommand(
  deps: WorkforceWriteDeps,
  code: string,
): WriteCommand<ApproveSeparationInput, SeparationSubject> {
  return {
    module: 'workforce',
    entity: 'separation',
    permission: { kind: 'catalogue', key: APPROVE },
    schema: approveSeparationSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadSubject(deps, tx, code),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertSeparationApprovable(existing));
      const row = await approveSeparationRow(session.tx, existing, session.actor.id, session.stamp);
      if (row === 'conflict') {
        return 'conflict';
      }
      const policy = await applyPolicy(
        session.tx,
        existing,
        'separation_approved',
        row.lastWorkingDay,
        session.stamp,
      );
      return { ...row, employee: existing.employee, exitPolicy: existing.exitPolicy, ...policy };
    },
    auditedRows: (session, record) => rows(session.existing, record, 'update'),
    toData: dataOf,
    branchId: (record) => record.employee.homeBranchId,
  };
}

function settleCommand(
  deps: WorkforceWriteDeps,
  code: string,
): WriteCommand<SettleFnfInput, SeparationSubject> {
  return {
    module: 'workforce',
    entity: 'separation',
    permission: { kind: 'catalogue', key: APPROVE },
    schema: settleFnfSchema,
    expectedVersion: (input) => input.version,
    load: (tx, input) => loadSubject(deps, tx, code, input.separationId),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertFnfSettleable(existing));
      const row = await settleFnfRow(
        session.tx,
        existing,
        { settledOn: session.input.settledOn, reference: session.input.reference.trim() },
        session.stamp,
      );
      if (row === 'conflict') {
        return 'conflict';
      }
      const policy = await applyPolicy(
        session.tx,
        existing,
        'fnf_settled',
        session.input.settledOn,
        session.stamp,
      );
      return { ...row, employee: existing.employee, exitPolicy: existing.exitPolicy, ...policy };
    },
    auditedRows: (session, record) => rows(session.existing, record, 'update'),
    toData: dataOf,
    branchId: (record) => record.employee.homeBranchId,
  };
}
