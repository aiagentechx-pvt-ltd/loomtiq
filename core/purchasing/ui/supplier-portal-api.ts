import type {
  GatePassSheet,
  IssueGatePassInput,
  SupplierCommitPackingList,
  SupplierPackingListImport,
  SupplierPortalHome,
  SupplierPortalOrderDetail,
} from '@loomtiq/contracts';
import type {
  GatePassWriteResult,
  PackingListCommitOutcome,
  PackingListPreviewOutcome,
  PackingListTemplateOutcome,
} from './purchasing-read-api';

export interface SupplierPackingListPreviewRequest {
  request: SupplierPackingListImport;
  file: File;
}

export interface SupplierPackingListCommitRequest {
  request: SupplierCommitPackingList;
  file: File;
}

/** The supplier always comes from the signed-in user, so no method takes one. */
export interface SupplierPortalApi {
  /** Rejects with `SupplierPortalRateLimitedError` on a 429 and with a plain error on any other failed read. */
  home(): Promise<SupplierPortalHome>;
  /** One confirmed order; null when the supplier has no such order. Rejects as `home` does. */
  order(purchaseOrderId: string): Promise<SupplierPortalOrderDetail | null>;
  packingListTemplate(): Promise<PackingListTemplateOutcome>;
  previewPackingList(
    request: SupplierPackingListPreviewRequest,
  ): Promise<PackingListPreviewOutcome>;
  commitPackingList(request: SupplierPackingListCommitRequest): Promise<PackingListCommitOutcome>;
  /** The pass with its lines; null when the supplier has no such expected receipt. */
  gatePassSheet(expectedReceiptId: string): Promise<GatePassSheet | null>;
  /** A refusal comes back as `ok: false`; a network error rejects. */
  issueGatePass(command: IssueGatePassInput): Promise<GatePassWriteResult>;
}

/** The portal answered 429. The message is the contract's `rate_limited` text. */
export class SupplierPortalRateLimitedError extends Error {}
