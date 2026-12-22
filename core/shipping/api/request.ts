import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface ShippingRequest {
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

/** A signed-in user with an active branch. A dispatch belongs to one branch. */
export function signedInWithBranch(request: ShippingRequest): SignedIn {
  const { accessPrincipal } = request;
  if (!accessPrincipal?.auth) {
    throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in to continue.');
  }
  const { activeBranchId, auth, loginId, permissions } = accessPrincipal;
  if (activeBranchId === null) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch to continue.');
  }
  return { loginId, permissions, auth, branchId: activeBranchId };
}
