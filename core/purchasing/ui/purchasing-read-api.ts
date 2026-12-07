import type {
  ConfirmGoodsReceiptInput,
  DiscardGoodsReceiptDraftInput,
  ExpectedReceiptDetail,
  GoodsReceiptDetail,
  GoodsReceiptResult,
  InboundBoardPage,
  InboundBoardQuery,
  InboundSummary,
  PurchaseOrderDetail,
  RecordUnloadingInput,
  SaveGoodsReceiptDraftInput,
  UnloadingResult,
  WaitingStatusPage,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** The inbound board talks to this port. The HTTP client and the sample store both fit. */
export interface PurchasingReadApi {
  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage>;
  /** Tile counts for the active branch's business date; the server takes branches and date from the session. */
  inboundSummary(): Promise<InboundSummary>;
}

export type PurchasingWriteResult =
  | { ok: true; receipt: GoodsReceiptResult }
  | { ok: false; failure: WriteFailureBody };

export type UnloadingWriteResult =
  | { ok: true; unloading: UnloadingResult }
  | { ok: false; failure: WriteFailureBody };

export type PhotoUploadResult =
  | { ok: true; photo: { id: string; name: string } }
  | { ok: false; failure: WriteFailureBody };

/** Receiving loads documents and posts goods-receipt commands through this port. */
export interface PurchasingReceivingApi {
  expectedReceipt(id: string): Promise<ExpectedReceiptDetail | null>;
  purchaseOrder(id: string): Promise<PurchaseOrderDetail | null>;
  goodsReceipt(id: string): Promise<GoodsReceiptDetail | null>;
  /** The waiting so far of each expected receipt that has a gate visit. The others have no row. */
  waitingStatus(expectedReceiptIds: readonly string[]): Promise<WaitingStatusPage>;
  saveGoodsReceiptDraft(command: SaveGoodsReceiptDraftInput): Promise<PurchasingWriteResult>;
  confirmGoodsReceipt(command: ConfirmGoodsReceiptInput): Promise<PurchasingWriteResult>;
  discardGoodsReceiptDraft(command: DiscardGoodsReceiptDraftInput): Promise<PurchasingWriteResult>;
  recordUnloading(command: RecordUnloadingInput): Promise<UnloadingWriteResult>;
  /** Stores one photo and returns the file id a draft names in `photoFileIds`. */
  uploadPhoto(file: File): Promise<PhotoUploadResult>;
}

/** Board reads plus receiving reads and commands. */
export type PurchasingApi = PurchasingReadApi & PurchasingReceivingApi;
