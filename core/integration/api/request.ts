import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

export interface IntegrationRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
    activeBranchId: string | null;
  };
}

export interface SignedIn {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
  activeBranchId: string | null;
}

export function signedIn(request: IntegrationRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use the connectors.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    activeBranchId: principal.activeBranchId,
  };
}

/** A connection is made at the active branch. With none chosen it is refused. */
export function activeBranch(principal: SignedIn): string {
  if (!principal.activeBranchId) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch before you connect it.');
  }
  return principal.activeBranchId;
}

/** Refuses a body whose fields differ from the address they were sent to. */
export function assertSameIds(body: unknown, address: Readonly<Record<string, string>>): void {
  const different = Object.entries(address).filter(
    ([field, value]) =>
      typeof body !== 'object' || body === null || Reflect.get(body, field) !== value,
  );
  if (different.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: different.map(([field, value]) => ({
        field,
        message: `The address says ${value}, and the body says something else.`,
      })),
    });
  }
}
