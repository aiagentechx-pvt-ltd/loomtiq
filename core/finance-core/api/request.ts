import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface FinanceRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

export function signedIn(request: FinanceRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use finance core.');
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}
