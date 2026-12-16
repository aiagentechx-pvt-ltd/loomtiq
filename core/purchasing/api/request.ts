import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface PurchasingRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
    activeBranchId: string | null;
    party?: { id: string } | null;
  };
}

export interface SignedIn {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
  activeBranchId: string | null;
  partyId: string | null;
}

export function signedIn(request: PurchasingRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use purchasing.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    activeBranchId: principal.activeBranchId,
    partyId: principal.party?.id ?? null,
  };
}

/** A command runs at the principal's active branch; with none chosen it is refused. */
export function activeBranch(principal: SignedIn): string {
  if (!principal.activeBranchId) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch before you receive goods.');
  }
  return principal.activeBranchId;
}
