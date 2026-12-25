import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

/** Who calls, as access resolved it. */
interface Principal {
  readonly loginId: string;
  readonly permissions: ReadonlySet<string>;
  readonly auth: VerifiedAuthContext | null;
  readonly activeBranchId: string | null;
}

export interface ProductionRequest {
  readonly accessPrincipal?: Principal;
}

export type SignedIn = Principal & { readonly auth: VerifiedAuthContext };

export function signedIn({ accessPrincipal }: ProductionRequest): SignedIn {
  if (!accessPrincipal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use production.');
  }
  return { ...accessPrincipal, auth: accessPrincipal.auth };
}

export function activeBranchOf(request: ProductionRequest): string {
  const { activeBranchId } = signedIn(request);
  if (activeBranchId === null) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch to continue.');
  }
  return activeBranchId;
}
