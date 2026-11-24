import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage, type WriteStamp } from '@loomtiq/write';
import type { EmployeeStatus, StatusChangeTrigger } from '@loomtiq/contracts';
import {
  findSeparationByEmployee,
  insertEmploymentEvent,
  supersedeSeparation,
  updateEmployeeStatus,
  type EmployeeRecord,
  type EmploymentEventRecord,
  type SeparationRecord,
} from '../infra/repository';

export interface StatusChange {
  readonly status: EmployeeStatus;
  readonly reason: string;
  readonly effectiveOn: string;
  readonly trigger: StatusChangeTrigger;
}

/**
 * Change an employee's status and write the outbox row in the caller's
 * transaction. Both commit, or neither does. Every status change in the module
 * goes through here, so there is no change without an event.
 *
 * `stamp` belongs to the command's own record. The employee row takes its own
 * next version.
 */
export async function changeStatus(
  tx: AppDatabase,
  current: EmployeeRecord,
  change: StatusChange,
  stamp: WriteStamp,
): Promise<{
  employee: EmployeeRecord;
  event: EmploymentEventRecord;
  /** Set when making the employee active superseded the approved separation. */
  superseded?: { before: SeparationRecord; after: SeparationRecord };
}> {
  const employee = await updateEmployeeStatus(
    tx,
    current,
    { status: change.status, reason: change.reason, effectiveOn: change.effectiveOn },
    { ...stamp, version: current.version + 1 },
  );
  if (employee === 'conflict') {
    throw new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
  }
  const event = await insertEmploymentEvent(tx, {
    id: uuidv7(),
    employeeId: current.id,
    fromStatus: current.status,
    toStatus: change.status,
    reason: change.reason,
    effectiveOn: change.effectiveOn,
    trigger: change.trigger,
    stamp,
  });
  if (change.status !== 'active') {
    return { employee, event };
  }
  // A rehire ends the exit. The approved separation stays as history, and
  // nothing recorded on it from here on can change the status.
  const open = await findSeparationByEmployee(tx, current.id);
  if (!open || open.state !== 'approved') {
    return { employee, event };
  }
  const after = await supersedeSeparation(tx, open, { ...stamp, version: open.version + 1 });
  if (after === 'conflict') {
    throw new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
  }
  return { employee, event, superseded: { before: open, after } };
}
