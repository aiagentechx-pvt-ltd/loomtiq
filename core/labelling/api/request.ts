import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface LabellingRequest {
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

export function signedIn(request: LabellingRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use labelling.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    activeBranchId: principal.activeBranchId,
  };
}

/** Printers belong to a branch: the principal's active one. With none chosen, the request is refused. */
export function activeBranch(principal: SignedIn): string {
  if (!principal.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you work with printers.',
    );
  }
  return principal.activeBranchId;
}
