import type { AuditedRow } from '@loomtiq/write';
import type {
  AccessRequestRecord,
  EmployeeRecord,
  EmploymentEventRecord,
  SeparationRecord,
} from '../infra/repository';

type Action = 'insert' | 'update';

export function employeeRow(
  before: EmployeeRecord | null,
  after: EmployeeRecord,
  action: Action,
): AuditedRow {
  return {
    entity: 'employee',
    entityId: after.id,
    action,
    branchId: after.homeBranchId,
    fields: [
      { field: 'code', before: before?.code, after: after.code },
      { field: 'full_name', before: before?.fullName, after: after.fullName },
      { field: 'designation', before: before?.designation, after: after.designation },
      { field: 'date_of_joining', before: before?.dateOfJoining, after: after.dateOfJoining },
      { field: 'work_email', before: before?.workEmail ?? null, after: after.workEmail },
      { field: 'mobile', before: before?.mobile ?? null, after: after.mobile },
      { field: 'company_id', before: before?.companyId, after: after.companyId },
      { field: 'home_branch_id', before: before?.homeBranchId, after: after.homeBranchId },
      { field: 'status', before: before?.status, after: after.status },
      { field: 'status_reason', before: before?.statusReason ?? null, after: after.statusReason },
      {
        field: 'status_effective_on',
        before: before?.statusEffectiveOn ?? null,
        after: after.statusEffectiveOn,
      },
      { field: 'source', before: before?.source, after: after.source },
      { field: 'external_ref', before: before?.externalRef ?? null, after: after.externalRef },
    ],
  };
}

export function separationRow(
  before: SeparationRecord | null,
  after: SeparationRecord,
  homeBranchId: string,
  action: Action,
): AuditedRow {
  return {
    entity: 'separation',
    entityId: after.id,
    action,
    branchId: homeBranchId,
    fields: [
      { field: 'employee_id', before: before?.employeeId, after: after.employeeId },
      { field: 'last_working_day', before: before?.lastWorkingDay, after: after.lastWorkingDay },
      { field: 'reason', before: before?.reason, after: after.reason },
      { field: 'remarks', before: before?.remarks, after: after.remarks },
      { field: 'state', before: before?.state, after: after.state },
      { field: 'approved_by', before: before?.approvedBy ?? null, after: after.approvedBy },
      {
        field: 'approved_at',
        before: before?.approvedAt?.toISOString() ?? null,
        after: after.approvedAt?.toISOString() ?? null,
      },
      { field: 'fnf_status', before: before?.fnfStatus, after: after.fnfStatus },
      { field: 'fnf_settled_on', before: before?.fnfSettledOn ?? null, after: after.fnfSettledOn },
      { field: 'fnf_reference', before: before?.fnfReference ?? null, after: after.fnfReference },
      {
        field: 'superseded_at',
        before: before?.supersededAt?.toISOString() ?? null,
        after: after.supersededAt?.toISOString() ?? null,
      },
    ],
  };
}

export function accessRequestRow(
  before: AccessRequestRecord | null,
  after: AccessRequestRecord,
  homeBranchId: string,
  action: Action,
): AuditedRow {
  return {
    entity: 'access_request',
    entityId: after.id,
    action,
    branchId: homeBranchId,
    fields: [
      { field: 'employee_id', before: before?.employeeId, after: after.employeeId },
      { field: 'note', before: before?.note, after: after.note },
      { field: 'state', before: before?.state, after: after.state },
    ],
  };
}

export function eventRow(after: EmploymentEventRecord, homeBranchId: string): AuditedRow {
  return {
    entity: 'employment_event',
    entityId: after.id,
    action: 'insert',
    branchId: homeBranchId,
    outcome: 'created',
    fields: [
      { field: 'employee_id', after: after.employeeId },
      { field: 'from_status', after: after.fromStatus },
      { field: 'to_status', after: after.toStatus },
      { field: 'reason', after: after.reason },
      { field: 'effective_on', after: after.effectiveOn },
      { field: 'trigger', after: after.trigger },
    ],
  };
}
