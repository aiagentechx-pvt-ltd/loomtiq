import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface QualityRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
    activeBranchId: string | null;
  };
}

export interface SignedIn {
  readonly loginId: string;
  readonly permissions: ReadonlySet<string>;
  readonly auth: VerifiedAuthContext;
  readonly branchId: string;
}

/** A signed-in user with an active branch. Everything quality reads or writes belongs to one branch. */
export function signedInWithBranch(request: QualityRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in to continue.');
  }
  if (principal.activeBranchId === null) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch to continue.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    branchId: principal.activeBranchId,
  };
}
