import { listRecordHistory, type HistoryEntry } from '@loomtiq/audit';
import { readSessionSetting, type AppDatabase } from '@loomtiq/db';
import type {
  EmployeeData,
  ExitPolicy,
  SeparationData,
  AccessRequestData,
} from '@loomtiq/contracts';
import {
  findLatestAccessRequest,
  findOpenAccessRequest,
  findSeparationByEmployee,
  type AccessRequestRecord,
  type EmployeeRecord,
  type SeparationRecord,
} from '../infra/repository';

/** An employee with the records the screens show beside it. */
export interface EmployeeView extends EmployeeRecord {
  separation: SeparationRecord | null;
  /** The open request, or the latest one when none is open. */
  accessRequest: AccessRequestRecord | null;
  exitPolicy: ExitPolicy;
  createdByLabel: string;
  updatedByLabel: string;
  approvedByLabel: string | null;
  requestedByLabel: string | null;
}

export async function loadView(
  tx: AppDatabase,
  record: EmployeeRecord,
  exitPolicy: ExitPolicy,
  options: { labels: boolean } = { labels: true },
): Promise<EmployeeView> {
  const separation = await findSeparationByEmployee(tx, record.id);
  const accessRequest =
    (await findOpenAccessRequest(tx, record.id)) ?? (await findLatestAccessRequest(tx, record.id));
  return withLabels(tx, record, separation, accessRequest, exitPolicy, options.labels);
}

export function viewOf(
  record: EmployeeRecord,
  separation: SeparationRecord | null,
  accessRequest: AccessRequestRecord | null,
  exitPolicy: ExitPolicy,
  labels?: Partial<
    Pick<EmployeeView, 'createdByLabel' | 'updatedByLabel' | 'approvedByLabel' | 'requestedByLabel'>
  >,
): EmployeeView {
  return {
    ...record,
    separation,
    accessRequest,
    exitPolicy,
    createdByLabel: labels?.createdByLabel ?? record.createdBy,
    updatedByLabel: labels?.updatedByLabel ?? record.updatedBy,
    approvedByLabel: labels?.approvedByLabel ?? separation?.approvedBy ?? null,
    requestedByLabel: labels?.requestedByLabel ?? accessRequest?.requestedBy ?? null,
  };
}

async function withLabels(
  tx: AppDatabase,
  record: EmployeeRecord,
  separation: SeparationRecord | null,
  accessRequest: AccessRequestRecord | null,
  exitPolicy: ExitPolicy,
  labels: boolean,
): Promise<EmployeeView> {
  if (!labels) {
    return viewOf(record, separation, accessRequest, exitPolicy);
  }
  const branchIds = await sessionBranchIds(tx);
  const history = await entries(tx, 'employee', record.id, branchIds);
  const approval = separation
    ? (await entries(tx, 'separation', separation.id, branchIds)).find(
        (item) => item.fieldName === 'state' && item.after === 'approved',
      )
    : undefined;
  const request = accessRequest
    ? (await entries(tx, 'access_request', accessRequest.id, branchIds)).find(
        (item) => item.fieldName === 'state' && item.after === 'open',
      )
    : undefined;
  const code = history.filter((item) => item.fieldName === 'code');
  const newest = history[0];
  return viewOf(record, separation, accessRequest, exitPolicy, {
    createdByLabel: code[code.length - 1]?.actorLabel ?? record.createdBy,
    updatedByLabel: newest?.actorLabel ?? record.updatedBy,
    approvedByLabel: approval?.actorLabel ?? separation?.approvedBy ?? null,
    requestedByLabel: request?.actorLabel ?? accessRequest?.requestedBy ?? null,
  });
}

async function entries(
  tx: AppDatabase,
  entity: string,
  entityId: string,
  branchIds: readonly string[],
): Promise<readonly HistoryEntry[]> {
  const page = await listRecordHistory(
    tx,
    { module: 'workforce', entity, entityId, limit: 100 },
    branchIds,
  );
  return page.items;
}

async function sessionBranchIds(tx: AppDatabase): Promise<string[]> {
  const raw = await readSessionSetting(tx, 'app.branch_ids');
  return raw ? raw.split(',').filter((id) => id.length > 0) : [];
}

export function separationData(
  record: SeparationRecord | null,
  approvedByLabel: string | null,
): SeparationData | null {
  if (!record) {
    return null;
  }
  return {
    id: record.id,
    lastWorkingDay: record.lastWorkingDay,
    reason: record.reason,
    remarks: record.remarks,
    state: record.state,
    approvedBy: record.state === 'approved' ? approvedByLabel : null,
    approvedAt: record.approvedAt ? record.approvedAt.toISOString() : null,
    fnfStatus: record.fnfStatus,
    fnfSettledOn: record.fnfSettledOn,
    fnfReference: record.fnfReference,
    version: record.version,
  };
}

export function accessRequestData(
  record: AccessRequestRecord | null,
  requestedByLabel: string | null,
): AccessRequestData | null {
  if (!record) {
    return null;
  }
  return {
    id: record.id,
    state: record.state,
    requestedBy: requestedByLabel ?? record.requestedBy,
    requestedAt: record.requestedAt.toISOString(),
    note: record.note,
    version: record.version,
  };
}

export function toData(view: EmployeeView): EmployeeData {
  return {
    id: view.id,
    code: view.code,
    fullName: view.fullName,
    designation: view.designation,
    dateOfJoining: view.dateOfJoining,
    workEmail: view.workEmail,
    mobile: view.mobile,
    companyId: view.companyId,
    homeBranchId: view.homeBranchId,
    status: view.status,
    statusReason: view.statusReason,
    statusEffectiveOn: view.statusEffectiveOn,
    source: view.source,
    externalRef: view.externalRef,
    separation: separationData(view.separation, view.approvedByLabel),
    accessRequest: accessRequestData(view.accessRequest, view.requestedByLabel),
    exitPolicy: view.exitPolicy,
    version: view.version,
    createdAt: view.createdAt.toISOString(),
    createdBy: view.createdByLabel,
    updatedAt: view.updatedAt.toISOString(),
    updatedBy: view.updatedByLabel,
  };
}
