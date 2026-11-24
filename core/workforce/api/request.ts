import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';

export interface WorkforceRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
  };
}

export function signedIn(request: WorkforceRequest): {
  loginId: string;
  permissions: ReadonlySet<string>;
  auth: VerifiedAuthContext;
} {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Missing permission workforce.employee.view.');
  }
  return { loginId: principal.loginId, permissions: principal.permissions, auth: principal.auth };
}
