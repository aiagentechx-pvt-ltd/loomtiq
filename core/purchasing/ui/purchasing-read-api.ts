import type {
  CloseExpectedReceiptRestInput,
  CloseExpectedReceiptRestResult,
  FlagPackageIssueInput,
  CommitPackingListInput,
  ConfirmGoodsReceiptInput,
  DiscardGoodsReceiptDraftInput,
  ExpectedReceiptDetail,
  ExpectedReceiptResult,
  GatePassResult,
  GatePassSheet,
  GoodsReceiptDetail,
  GoodsReceiptResult,
  InboundBoardPage,
  InboundBoardQuery,
  InboundSummary,
  IssueGatePassInput,
  OpenOrderLinePage,
  OpenOrderLinesQuery,
  OpenOrderSuppliers,
  PackageLabels,
  PackageIssueReasons,
  PackageIssueResult,
  PackageWeightReasons,
  PackageWeightResult,
  packageTypesSchema,
  OrderImportCommitResult,
  PackingListCommitResult,
  PackingListImport,
  PackingListPreview,
  PackingListTemplateQuery,
  PurchaseOrderDetail,
  PurchaseOrderImport,
  PurchaseOrderImportPreview,
  PurchaseOrderListQuery,
  PurchaseOrderPage,
  ReceivedPackages,
  RecordPackageWeightInput,
  RecordUnloadingInput,
  RestClosureReasons,
  SaveExpectedReceiptInput,
  SaveGoodsReceiptDraftInput,
  SubmitExpectedReceiptInput,
  UnloadingResult,
  VoidExpectedReceiptInput,
  WaitingStatusPage,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { z } from 'zod';

/** The inbound board talks to this port. The HTTP client and the sample store both fit. */
export interface PurchasingReadApi {
  inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage>;
  /** Tile counts for the active branch's business date; the server takes branches and date from the session. */
  inboundSummary(): Promise<InboundSummary>;
}

/** One label per declared package on the expected receipt. Null when the receipt is missing. */
export interface PackageLabelsApi {
  packageLabels(expectedReceiptId: string): Promise<PackageLabels | null>;
}

export type GatePassWriteResult =
  { ok: true; result: GatePassResult } | { ok: false; failure: WriteFailureBody };

/** The gate pass of one expected receipt, for its printed sheet and for a gate scan. */
export interface GatePassApi {
  /** The pass with its lines; `gatePass` is null before one is issued. Null when the receipt is missing. */
  gatePassSheet(expectedReceiptId: string): Promise<GatePassSheet | null>;
  /** Null when no pass has this code. */
  gatePassByCode(code: string): Promise<GatePassSheet | null>;
  /** Issues the pass. A refusal comes back as `ok: false`; a network error rejects. */
  issueGatePass(command: IssueGatePassInput): Promise<GatePassWriteResult>;
}

/** The purchase-order list talks to this port. Joined into PurchasingApi, not the board. */
export interface PurchaseOrderListApi {
  purchaseOrders(query: PurchaseOrderListQuery): Promise<PurchaseOrderPage>;
}

export type PurchasingWriteResult =
  { ok: true; receipt: GoodsReceiptResult } | { ok: false; failure: WriteFailureBody };

export type UnloadingWriteResult =
  { ok: true; unloading: UnloadingResult } | { ok: false; failure: WriteFailureBody };

export type PackageWeightWriteResult =
  { ok: true; weighing: PackageWeightResult } | { ok: false; failure: WriteFailureBody };

export type PackageIssueWriteResult =
  { ok: true; issue: PackageIssueResult } | { ok: false; failure: WriteFailureBody };

export type PhotoUploadResult =
  { ok: true; photo: { id: string; name: string } } | { ok: false; failure: WriteFailureBody };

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
  /** Every declared package of the goods receipt with its latest weighing. Null when it is missing. */
  receivedPackages(goodsReceiptId: string): Promise<ReceivedPackages | null>;
  /** The edition's reasons for a weight beyond tolerance. */
  packageWeightReasons(): Promise<PackageWeightReasons>;
  /** Weighs one declared package of a draft. Weighing again adds a row; the latest counts. */
  recordPackageWeight(command: RecordPackageWeightInput): Promise<PackageWeightWriteResult>;
  /** The edition's reasons for a package issue; none when it flags no packages. */
  packageIssueReasons(): Promise<PackageIssueReasons>;
  /** Flags an issue on one declared package of a draft. The draft's read then lists it. */
  flagPackageIssue(command: FlagPackageIssueInput): Promise<PackageIssueWriteResult>;
}

export type ExpectedReceiptWriteResult =
  { ok: true; result: ExpectedReceiptResult } | { ok: false; failure: WriteFailureBody };

export type CloseRestWriteResult =
  { ok: true; result: CloseExpectedReceiptRestResult } | { ok: false; failure: WriteFailureBody };

/** Closing what is still expected on an expected receipt that was received in parts. */
export interface PurchasingRestApi {
  /** The edition's reasons for closing a rest; none when it closes no rests. */
  restClosureReasons(): Promise<RestClosureReasons>;
  closeExpectedReceiptRest(command: CloseExpectedReceiptRestInput): Promise<CloseRestWriteResult>;
}

/** The edition's package types, each with the attributes a package of the type carries. */
export type PackageTypes = z.infer<typeof packageTypesSchema>;

/** Entering an expected receipt by hand: the open order lines to pick from, and its commands. */
export interface PurchasingEntryApi {
  /** Active suppliers with an open order line at the active branch, by name. */
  openOrderSuppliers(): Promise<OpenOrderSuppliers>;
  openOrderLines(query: OpenOrderLinesQuery): Promise<OpenOrderLinePage>;
  /** The package types of the edition's pack; none when it has no pack. */
  packageTypes(): Promise<PackageTypes>;
  saveExpectedReceipt(command: SaveExpectedReceiptInput): Promise<ExpectedReceiptWriteResult>;
  submitExpectedReceipt(command: SubmitExpectedReceiptInput): Promise<ExpectedReceiptWriteResult>;
  voidExpectedReceipt(command: VoidExpectedReceiptInput): Promise<ExpectedReceiptWriteResult>;
}

export type PackingListTemplateOutcome =
  { ok: true; bytes: ArrayBuffer } | { ok: false; failure: WriteFailureBody };

export type PackingListPreviewOutcome =
  { ok: true; preview: PackingListPreview } | { ok: false; failure: WriteFailureBody };

export type PackingListCommitOutcome =
  { ok: true; result: PackingListCommitResult } | { ok: false; failure: WriteFailureBody };

export interface PackingListPreviewRequest {
  request: PackingListImport;
  file: File;
}

export interface PackingListCommitRequest {
  request: CommitPackingListInput;
  file: File;
}

/** A supplier's packing list: the template to fill in, a preview of the file, and the commit. */
export interface PurchasingPackingListApi {
  packingListTemplate(query: PackingListTemplateQuery): Promise<PackingListTemplateOutcome>;
  previewPackingList(request: PackingListPreviewRequest): Promise<PackingListPreviewOutcome>;
  commitPackingList(request: PackingListCommitRequest): Promise<PackingListCommitOutcome>;
}

/** Importing a packing list from the inbound board, where the clerk picks the supplier. */
export type InboundPackingListApi = PurchasingPackingListApi &
  Pick<PurchasingEntryApi, 'openOrderSuppliers'>;

export type OrderImportTemplateOutcome =
  { ok: true; bytes: ArrayBuffer } | { ok: false; failure: WriteFailureBody };

export type OrderImportPreviewOutcome =
  { ok: true; preview: PurchaseOrderImportPreview } | { ok: false; failure: WriteFailureBody };

export type OrderImportCommitOutcome =
  { ok: true; result: OrderImportCommitResult } | { ok: false; failure: WriteFailureBody };

export interface OrderImportFileRequest {
  request: PurchaseOrderImport;
  file: File;
}

/** Purchase-order file import: the template, a preview of the file, and the commit. */
export interface PurchasingOrderImportApi {
  orderImportTemplate(): Promise<OrderImportTemplateOutcome>;
  previewOrderImport(request: OrderImportFileRequest): Promise<OrderImportPreviewOutcome>;
  commitOrderImport(request: OrderImportFileRequest): Promise<OrderImportCommitOutcome>;
}

/** Board reads plus package labels, the purchase-order list, receiving, expected receipt entry, closing a rest, packing list, and order import. */
export type PurchasingApi = PurchasingReadApi &
  PackageLabelsApi &
  PurchaseOrderListApi &
  PurchasingReceivingApi &
  PurchasingEntryApi &
  PurchasingRestApi &
  PurchasingPackingListApi &
  PurchasingOrderImportApi &
  GatePassApi;
