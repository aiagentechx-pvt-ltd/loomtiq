import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { ResolvedScope } from '@loomtiq/tenancy';

/** A business refusal, shown against one field. */
export function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

export function notFound(what: string, id: string): WriteError {
  return new WriteError(WriteErrorCode.notFound, `${what} ${id} was not found.`);
}

/** The version the client read is not the stored one. */
export function versionConflict(
  current: { version: number; updatedAt: Date; updatedBy: string },
  changedByName = current.updatedBy,
): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: changedByName },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

/** The command's branch is the principal's active branch; it must be one the principal may use. */
export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Branch ${branchId} is not in your scope.`,
    );
  }
}
