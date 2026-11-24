import { assertUuid } from './uuid';

/** Server-side assignment. The id is the branch or company the user is working in, not a request field. */
export type ScopeAssignment =
  | { level: 'branch'; branchId: string }
  | { level: 'company'; companyId: string }
  | { level: 'unit'; unitId: string }
  | { level: 'corporate' };

/**
 * Tenant and user come from the verified token. The assignment comes from
 * server-side grants. Nothing in this object is copied from the request.
 */
export interface VerifiedAuthContext {
  tenantId: string;
  userId: string;
  assignment: ScopeAssignment;
}

/** Fields a request may carry. `withScopedTransaction` does not read them. */
export interface UntrustedRequestScope {
  tenantId?: string;
  tenant_id?: string;
  companyId?: string;
  companyIds?: readonly string[];
  branchId?: string;
  branchIds?: readonly string[];
  userId?: string;
}

export function assertVerifiedAuth(auth: VerifiedAuthContext): void {
  assertUuid(auth.tenantId, 'tenantId');
  assertUuid(auth.userId, 'userId');
  switch (auth.assignment.level) {
    case 'branch':
      assertUuid(auth.assignment.branchId, 'branchId');
      return;
    case 'company':
      assertUuid(auth.assignment.companyId, 'companyId');
      return;
    case 'unit':
      assertUuid(auth.assignment.unitId, 'unitId');
      return;
    case 'corporate':
      return;
    default: {
      const unknown: never = auth.assignment;
      throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
    }
  }
}

/**
 * Copies the verified auth and drops every request field. Callers pass the
 * request so it cannot be forwarded into the session by accident.
 */
export function verifiedAuthOnly(
  auth: VerifiedAuthContext,
  _request?: UntrustedRequestScope,
): VerifiedAuthContext {
  return {
    tenantId: auth.tenantId,
    userId: auth.userId,
    assignment: copyAssignment(auth.assignment),
  };
}

function copyAssignment(assignment: ScopeAssignment): ScopeAssignment {
  switch (assignment.level) {
    case 'branch':
      return { level: 'branch', branchId: assignment.branchId };
    case 'company':
      return { level: 'company', companyId: assignment.companyId };
    case 'unit':
      return { level: 'unit', unitId: assignment.unitId };
    case 'corporate':
      return { level: 'corporate' };
    default: {
      const unknown: never = assignment;
      throw new Error(`Unknown scope assignment ${JSON.stringify(unknown)}.`);
    }
  }
}
