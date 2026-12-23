import type {
  ExpectedReceiptDetail,
  InboundBoardRow,
  PackingListTemplateQuery,
  PurchaseOrderRow,
} from '@loomtiq/contracts';
import {
  memoryCommitOrderImport,
  memoryCommitPackingList,
  memoryOrderImportTemplate,
  memoryPackingListTemplate,
  memoryPreviewOrderImport,
  memoryPreviewPackingList,
  recordOrderImportOnList,
  recordPackingListOnBoard,
  type OrderImportCommits,
  type PackingListCommits,
} from './memory-packing-list';
import type {
  OrderImportCommitOutcome,
  OrderImportFileRequest,
  OrderImportPreviewOutcome,
  OrderImportTemplateOutcome,
  PackingListCommitOutcome,
  PackingListCommitRequest,
  PackingListPreviewOutcome,
  PackingListPreviewRequest,
  PackingListTemplateOutcome,
} from './purchasing-read-api';
import { purchaseOrderSample } from './purchasing-sample';

export interface MemoryImportCommitState {
  packingListCommits: PackingListCommits;
  /** A preview leaves out a live receipt that is voided here. */
  expectedReceipts: Map<string, ExpectedReceiptDetail>;
  orderImportCommits: OrderImportCommits;
  /** Mutable purchase-order list rows; a created import prepends here. */
  orderListRows: PurchaseOrderRow[];
}

/** Cloned sample purchase-order rows for the memory list and import commits. */
export function emptyOrderImportListRows(): PurchaseOrderRow[] {
  return purchaseOrderSample.map((row) => structuredClone(row));
}

type BoardSupplier = InboundBoardRow['supplier'];

/** Packing-list and order-import sample writes shared by the memory purchasing API. */
export class MemoryPurchasingImports {
  private importCommits: MemoryImportCommitState = {
    packingListCommits: new Map(),
    expectedReceipts: new Map(),
    orderImportCommits: new Map(),
    orderListRows: [],
  };
  private packingListBoardRows: InboundBoardRow[] | null = null;
  private resolveBoardSupplier: ((supplierId: string) => BoardSupplier) | null = null;

  protected bindImportCommits(commits: MemoryImportCommitState): void {
    this.importCommits = commits;
  }

  /** When set, a packing-list commit upserts the receipt onto these board rows. */
  protected bindPackingListBoard(
    boardRows: InboundBoardRow[],
    resolveSupplier: (supplierId: string) => BoardSupplier,
  ): void {
    this.packingListBoardRows = boardRows;
    this.resolveBoardSupplier = resolveSupplier;
  }

  packingListTemplate(_query: PackingListTemplateQuery): Promise<PackingListTemplateOutcome> {
    return Promise.resolve(memoryPackingListTemplate());
  }

  previewPackingList(request: PackingListPreviewRequest): Promise<PackingListPreviewOutcome> {
    return Promise.resolve(memoryPreviewPackingList(this.importCommits.expectedReceipts, request));
  }

  commitPackingList(request: PackingListCommitRequest): Promise<PackingListCommitOutcome> {
    const outcome = memoryCommitPackingList(this.importCommits, request);
    if (outcome.ok && this.packingListBoardRows !== null && this.resolveBoardSupplier !== null) {
      recordPackingListOnBoard({
        boardRows: this.packingListBoardRows,
        result: outcome.result,
        request,
        supplier: this.resolveBoardSupplier(request.request.supplierId),
      });
    }
    return Promise.resolve(outcome);
  }

  orderImportTemplate(): Promise<OrderImportTemplateOutcome> {
    return Promise.resolve(memoryOrderImportTemplate());
  }

  previewOrderImport(request: OrderImportFileRequest): Promise<OrderImportPreviewOutcome> {
    return Promise.resolve(memoryPreviewOrderImport(request));
  }

  commitOrderImport(request: OrderImportFileRequest): Promise<OrderImportCommitOutcome> {
    const preview = memoryPreviewOrderImport(request);
    const outcome = memoryCommitOrderImport(this.importCommits.orderImportCommits, request);
    if (outcome.ok && preview.ok) {
      recordOrderImportOnList({
        listRows: this.importCommits.orderListRows,
        result: outcome.result,
        sourceSystemKey: request.request.sourceSystemKey,
        previewOrders: preview.preview.orders,
      });
    }
    return Promise.resolve(outcome);
  }
}
