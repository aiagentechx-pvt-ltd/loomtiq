import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { IntegrationReadCaller } from '../application/read-connections';
import type { IntegrationDeps } from './deps';

export interface IntegrationRequest {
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

export function signedIn(request: IntegrationRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to use the connectors.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    activeBranchId: principal.activeBranchId,
  };
}

export function readerOf(
  { db, resolver, ports }: IntegrationDeps,
  request: IntegrationRequest,
): IntegrationReadCaller {
  return { db, resolver, ports, auth: signedIn(request).auth };
}

/** A connection is made, and the backlog is counted, at the active branch. With none chosen both are refused. */
export function activeBranch(principal: SignedIn): string {
  if (!principal.activeBranchId) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch to continue.');
  }
  return principal.activeBranchId;
}

/** Refuses a body whose fields differ from the address they were sent to. */
export function assertSameIds(body: unknown, address: Readonly<Record<string, string>>): void {
  const different = Object.entries(address).filter(
    ([field, value]) =>
      typeof body !== 'object' || body === null || Reflect.get(body, field) !== value,
  );
  if (different.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: different.map(([field, value]) => ({
        field,
        message: `The address says ${value}, and the body says something else.`,
      })),
    });
  }
}
