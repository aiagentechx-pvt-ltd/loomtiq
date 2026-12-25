import type { SourceDocument } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { hasIssuedQuantity } from '../infra/material-request-queries';
import { lockRequestOfBranch } from '../infra/material-request-repository';
import { REQUEST_OPEN_STATE, servedDocumentOf } from './issue-against-request';

export interface HeldMaterialRequest {
  readonly materialRequestId: string;
  readonly number: string;
  readonly version: number;
  /** The document the request serves, or null when it serves none. */
  readonly forDocument: SourceDocument | null;
  readonly isOpen: boolean;
  /** Something was issued against it, even if it came back since. */
  readonly hasIssues: boolean;
}

/**
 * Locks a request of the branch until the caller's transaction ends, so that nobody issues against
 * it, cancels it or closes it meanwhile, and answers how far it is. For the module that owns the
 * document the request serves: take it before that document and before any stock, and take several
 * requests in id order. Null, with nothing locked, for an unknown id or a request of another branch.
 */
export async function holdMaterialRequest(
  tx: AppDatabase,
  wanted: { readonly materialRequestId: string; readonly branchId: string },
): Promise<HeldMaterialRequest | null> {
  const request = await lockRequestOfBranch(tx, wanted);
  if (request === null) {
    return null;
  }
  return {
    materialRequestId: request.id,
    number: request.number,
    version: request.version,
    forDocument: servedDocumentOf(request),
    isOpen: request.state === REQUEST_OPEN_STATE,
    // Read after the lock: an issue that committed while this waited is in it.
    hasIssues: await hasIssuedQuantity(tx, request.id),
  };
}
