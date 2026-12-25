import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { z } from 'zod';
import { refuse } from '../application/line-support';
import {
  MATERIAL_REQUEST_DOCUMENT_TYPE,
  PRODUCTION_ORDER_DOCUMENT_TYPE,
} from '../domain/reserved-document-type';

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
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you post or view stock.',
    );
  }
  return {
    loginId: principal.loginId,
    permissions: principal.permissions,
    auth: principal.auth,
    branchId: principal.activeBranchId,
  };
}

const DOCUMENT_NOT_ALLOWED = 'source_document_not_allowed';

/** Null for a body that names no document there; the command's own schema judges the rest of it. */
const documentTypeSchema = z
  .object({ type: z.string() })
  .transform((document) => document.type)
  .nullable()
  .catch(null);
const bodyDocumentTypesSchema = z.object({
  sourceDocument: documentTypeSchema,
  forDocument: documentTypeSchema,
});

type DocumentField = keyof z.output<typeof bodyDocumentTypesSchema>;

function documentTypeNamed(body: unknown, field: DocumentField): string | null {
  return bodyDocumentTypesSchema.safeParse(body).data?.[field] ?? null;
}

/**
 * Only a nested command may give a transfer a source document; over HTTP it would label a plain
 * move as serving a document.
 */
export function refuseSourceDocumentOverHttp(body: unknown): void {
  const type = documentTypeNamed(body, 'sourceDocument');
  if (type !== null) {
    refuse('sourceDocument', DOCUMENT_NOT_ALLOWED, type);
  }
}

/** An issue against a material request has its own route, which also uses the request's holds. */
export function refuseMaterialRequestOverHttp(body: unknown): void {
  const type = documentTypeNamed(body, 'sourceDocument');
  if (type === MATERIAL_REQUEST_DOCUMENT_TYPE) {
    refuse('sourceDocument', DOCUMENT_NOT_ALLOWED, type);
  }
}

/** Only the module that owns production orders may name one, in a nested command (ADR-0039 D1). */
export function refuseProductionOrderOverHttp(body: unknown, field: DocumentField): void {
  const type = documentTypeNamed(body, field);
  if (type === PRODUCTION_ORDER_DOCUMENT_TYPE) {
    refuse(field, DOCUMENT_NOT_ALLOWED, type);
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
