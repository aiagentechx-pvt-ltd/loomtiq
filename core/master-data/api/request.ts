import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface SignedIn {
  readonly loginId: string;
  readonly permissions: ReadonlySet<string>;
  readonly auth: VerifiedAuthContext;
}

export interface ItemRequest {
  accessPrincipal?: Omit<SignedIn, 'auth'> & { readonly auth: VerifiedAuthContext | null };
}

/** Item administration belongs to the tenant, so no active branch is asked for. */
export function signedIn({ accessPrincipal }: ItemRequest): SignedIn {
  if (!accessPrincipal?.auth) {
    throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in to continue.');
  }
  return { ...accessPrincipal, auth: accessPrincipal.auth };
}
