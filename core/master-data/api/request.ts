import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type { ItemAdminDeps, MasterDataWriteDeps } from '../application/deps';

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

/** What an item write needs: the host's part and this request's session. */
export function writerOf(
  deps: ItemAdminDeps,
  request: ItemRequest,
): ItemAdminDeps & MasterDataWriteDeps {
  const { auth, loginId, permissions } = signedIn(request);
  return {
    ...deps,
    auth,
    granted: permissions,
    actor: { type: 'user', id: auth.userId, label: loginId },
  };
}
