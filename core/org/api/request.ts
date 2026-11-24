import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface OrgRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

export function signedIn(request: OrgRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      'Missing permission master-data.organisation.view.',
    );
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}
