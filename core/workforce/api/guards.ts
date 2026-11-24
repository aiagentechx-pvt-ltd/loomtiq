import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import type { EmployeeData, EmployeeListData } from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write';
import { separationView } from '../domain/permissions';

const SEPARATION_VIEW = permissionKey(separationView);

export function canViewSeparation(permissions: ReadonlySet<string>): boolean {
  return permissions.has(SEPARATION_VIEW);
}

/** A caller without `workforce.separation.view` does not see the separation, even inside an employee. */
export function redactEmployee(data: EmployeeData, permissions: ReadonlySet<string>): EmployeeData {
  return canViewSeparation(permissions) ? data : { ...data, separation: null };
}

export function redactList(
  data: EmployeeListData,
  permissions: ReadonlySet<string>,
): EmployeeListData {
  return { ...data, rows: data.rows.map((row) => redactEmployee(row, permissions)) };
}

/**
 * The settlement filter would let a caller probe separations they may not see.
 * It is refused, not dropped, so a missing filter is never mistaken for an answer.
 */
export function assertSeparationFilter(query: unknown, permissions: ReadonlySet<string>): void {
  if (canViewSeparation(permissions)) {
    return;
  }
  const value =
    typeof query === 'object' && query !== null
      ? (query as Record<string, unknown>).fnfStatus
      : undefined;
  if (value !== undefined && value !== '') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${SEPARATION_VIEW}.`);
  }
}

/**
 * A 409 carries the server's copy of the record so the screen can show what
 * changed. For an employee that copy includes the separation, so it is cleared
 * for a caller who may not view it.
 */
export function redactConflict(
  body: WriteFailureBody,
  permissions: ReadonlySet<string>,
): WriteFailureBody {
  const server = body.conflict?.server;
  if (!body.conflict || canViewSeparation(permissions)) {
    return body;
  }
  if (typeof server !== 'object' || server === null || !('separation' in server)) {
    return body;
  }
  return { ...body, conflict: { ...body.conflict, server: { ...server, separation: null } } };
}
