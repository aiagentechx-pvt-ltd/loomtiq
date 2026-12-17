import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { z } from 'zod';
import { refuse } from '../application/line-support';

export interface InventoryRequest {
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

/** Commands and branch-scoped reads need a signed-in principal with an active branch. */
export function signedInWithBranch(request: InventoryRequest): SignedIn {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in to use inventory.');
  }
  if (principal.activeBranchId === null) {
    throw new AuthError(AuthErrorCode.outsideScope, 'Choose a branch before you post or view stock.');
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    branchId: principal.activeBranchId,
  };
}

const bodyNamingSourceDocument = z.object({ sourceDocument: z.object({ type: z.string() }) });

/**
 * Only a nested command may give a transfer a source document; over HTTP it would label a plain
 * move as serving a document.
 */
export function refuseSourceDocumentOverHttp(body: unknown): void {
  const named = bodyNamingSourceDocument.safeParse(body);
  if (named.success) {
    refuse('sourceDocument', 'source_document_not_allowed', named.data.sourceDocument.type);
  }
}

/** The host serves `/v1` and inventory's controllers `inventory`; contract paths carry both. */
const CONTRACT_PREFIX = '/v1/inventory/';

/**
 * The controller route of a contract path, so a route and the clients that call it share one
 * string and cannot drift apart. Throws at start-up when a path is not an inventory path.
 */
export function routeOf(contractPath: string): string {
  if (!contractPath.startsWith(CONTRACT_PREFIX)) {
    throw new Error(`Inventory path ${contractPath} is not under ${CONTRACT_PREFIX}.`);
  }
  return contractPath.slice(CONTRACT_PREFIX.length);
}
