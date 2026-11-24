import type { EmployeeStatus, FnfStatus, SeparationState } from '@loomtiq/contracts';

/** A business rule failed. The application turns it into a field or form error. */
export class WorkforceRuleError extends Error {
  readonly field: string | null;

  constructor(message: string, field: string | null = null) {
    super(message);
    this.name = 'WorkforceRuleError';
    this.field = field;
  }
}

export const employeeAlreadyInStatus = (status: EmployeeStatus): string =>
  status === 'inactive' ? 'The employee is already inactive.' : 'The employee is already active.';

/** Make inactive or make active. Setting the status it already has is refused. */
export function assertStatusChange(current: EmployeeStatus, next: EmployeeStatus): void {
  if (current === next) {
    throw new WorkforceRuleError(employeeAlreadyInStatus(current), 'status');
  }
}

export interface SeparationFacts {
  readonly state: SeparationState;
  readonly fnfStatus: FnfStatus;
}

export const separationNotDraft = 'An approved separation cannot be changed.';
export const separationAlreadyApproved = 'The separation is already approved.';
export const fnfNeedsApproval = 'Approve the separation before recording settlement.';
export const fnfNotPending = 'There is no settlement waiting to be recorded.';

/** Only a draft can be edited. Approved is final. Settlement has its own command. */
export function assertSeparationEditable(separation: SeparationFacts): void {
  if (separation.state !== 'draft') {
    throw new WorkforceRuleError(separationNotDraft);
  }
}

export function assertSeparationApprovable(separation: SeparationFacts): void {
  if (separation.state === 'approved') {
    throw new WorkforceRuleError(separationAlreadyApproved);
  }
}

export function assertFnfSettleable(separation: SeparationFacts): void {
  if (separation.state !== 'approved') {
    throw new WorkforceRuleError(fnfNeedsApproval);
  }
  if (separation.fnfStatus !== 'pending') {
    throw new WorkforceRuleError(fnfNotPending);
  }
}

export function initialFnfStatus(fnfApplicable: boolean): FnfStatus {
  return fnfApplicable ? 'pending' : 'not_applicable';
}

export const accessRequestAlreadyOpen = 'Access has already been requested for this employee.';
export const accessRequestNotOpen = 'Only an open request can change.';
export const accessRequestEmployeeInactive = 'An inactive employee cannot be given access.';

export function assertAccessRequestable(status: EmployeeStatus, hasOpenRequest: boolean): void {
  if (status !== 'active') {
    throw new WorkforceRuleError(accessRequestEmployeeInactive);
  }
  if (hasOpenRequest) {
    throw new WorkforceRuleError(accessRequestAlreadyOpen);
  }
}

export function assertAccessRequestOpen(state: string): void {
  if (state !== 'open') {
    throw new WorkforceRuleError(accessRequestNotOpen);
  }
}
