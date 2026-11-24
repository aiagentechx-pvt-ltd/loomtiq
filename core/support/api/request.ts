import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type {
  Requester,
  SupportCaller,
  SupportWriteDeps,
  TicketContext,
} from '../application/deps';
import type { SupportDeps } from './deps';

export interface SupportRequest {
  headers: Record<string, string | string[] | undefined>;
  accessPrincipal?: {
    loginId: string;
    displayName: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
    activeBranchId: string | null;
  };
}

function signedIn(request: SupportRequest) {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      'Missing permission support.tickets.view.',
    );
  }
  return { ...principal, auth: principal.auth };
}

export function readerOf(request: SupportRequest, deps: SupportDeps): SupportCaller {
  const principal = signedIn(request);
  return {
    db: deps.db,
    auth: principal.auth,
    resolver: deps.resolver,
    catalogue: deps.catalogue,
    permissions: principal.permissions,
  };
}

export function writerOf(request: SupportRequest, deps: SupportDeps): SupportWriteDeps {
  const principal = signedIn(request);
  const requester: Requester = {
    code: principal.loginId,
    name: principal.displayName,
    branchId: principal.activeBranchId,
  };
  return {
    ...readerOf(request, deps),
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    requester,
    context: contextOf(request),
  };
}

function header(request: SupportRequest, name: string): string | null {
  const value = request.headers[name];
  const text = Array.isArray(value) ? value[0] : value;
  return text && text.trim() !== '' ? text.trim() : null;
}

/**
 * What the request says about where the person was. The screen is the path of the page that made
 * the call (`Referer`, without its query so no token or filter is kept). The request reference is
 * `X-Request-Id` when the caller sent one. The record reference stays empty until a screen sends one.
 */
export function contextOf(request: SupportRequest): TicketContext {
  let screen: string | null = null;
  const referer = header(request, 'referer');
  if (referer) {
    try {
      screen = new URL(referer).pathname.slice(0, 200);
    } catch {
      screen = null;
    }
  }
  const requestId = header(request, 'x-request-id');
  return { screen, recordRef: null, requestId: requestId ? requestId.slice(0, 100) : null };
}
