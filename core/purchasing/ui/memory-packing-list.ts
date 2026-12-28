import {
  commitPackingListSchema,
  orderImportErrors,
  packingListErrors,
  packingListImportSchema,
  purchaseOrderImportSchema,
  type ExpectedReceiptDetail,
  type InboundBoardRow,
  type OrderImportCommitResult,
  type OrderImportOrder,
  type PackingListCommitResult,
  type PackingListPreview,
  type PurchaseOrderImportPreview,
  type PurchaseOrderRow,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import { packageCountTotal } from './package-counts';
import { packingListReplacementCommandId, packingListSamplePreview } from './packing-list-sample';
import type {
  OrderImportCommitOutcome,
  OrderImportFileRequest,
  OrderImportPreviewOutcome,
  OrderImportTemplateOutcome,
  PackingListCommitRequest,
  PackingListCommitOutcome,
  PackingListPreviewOutcome,
  PackingListPreviewRequest,
  PackingListTemplateOutcome,
} from './purchasing-read-api';

export type PackingListCommits = Map<
  string,
  { payloadKey: string; result: PackingListCommitResult }
>;

const SAMPLE_EXPECTED_RECEIPT_ID = '0199b2a0-7c31-7abc-8def-120000000002';

export function memoryPackingListTemplate(): PackingListTemplateOutcome {
  const bytes = new TextEncoder().encode('Supplier document number,Purchase order,Item code\n');
  return { ok: true, bytes: bytes.buffer };
}

/** The sample preview. Once its live receipt is voided, the file is a new import with a new command id. */
function previewNow(
  expectedReceipts: ReadonlyMap<string, ExpectedReceiptDetail>,
  { request, file }: PackingListPreviewRequest,
): PackingListPreview | null {
  const preview = packingListSamplePreview(file.name, request.mapping);
  const live = preview?.liveReceipt;
  if (!preview || !live || expectedReceipts.get(live.id)?.status !== 'voided') return preview;
  return { ...preview, liveReceipt: null, commandId: packingListReplacementCommandId };
}

export function memoryPreviewPackingList(
  expectedReceipts: ReadonlyMap<string, ExpectedReceiptDetail>,
  request: PackingListPreviewRequest,
): PackingListPreviewOutcome {
  const parsed = packingListImportSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const preview = previewNow(expectedReceipts, { request: parsed.data, file: request.file });
  return preview ? { ok: true, preview } : writeRefusal(packingListErrors.fileUnreadable);
}

/** Commits once per command id: the same id and payload return the stored result. */
export function memoryCommitPackingList(
  {
    packingListCommits: commits,
    expectedReceipts,
  }: {
    packingListCommits: PackingListCommits;
    expectedReceipts: ReadonlyMap<string, ExpectedReceiptDetail>;
  },
  request: PackingListCommitRequest,
): PackingListCommitOutcome {
  const parsed = commitPackingListSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const { commandId } = parsed.data;
  const payloadKey = JSON.stringify([parsed.data, request.file.name]);
  const replay = commits.get(commandId);
  if (replay) {
    return replay.payloadKey === payloadKey
      ? { ok: true, result: replay.result }
      : writeRefusal({
          code: 'idempotency_conflict',
          message: 'This command id was already used with different content.',
        });
  }
  const preview = previewNow(expectedReceipts, { request: parsed.data, file: request.file });
  if (!preview) return writeRefusal(packingListErrors.fileUnreadable);
  if (preview.refusedCount > 0) return writeRefusal(packingListErrors.rowsRefused);
  if (preview.liveReceipt && !parsed.data.replaces) {
    return writeRefusal(packingListErrors.documentInUse);
  }
  const result = { commandId, expectedReceiptId: SAMPLE_EXPECTED_RECEIPT_ID, number: 'ER-0002' };
  commits.set(commandId, { payloadKey, result });
  return { ok: true, result };
}

/** Puts the committed receipt on the board with packageCounts from the ready rows. */
export function recordPackingListOnBoard(args: {
  boardRows: InboundBoardRow[];
  result: PackingListCommitResult;
  request: PackingListCommitRequest;
  supplier: InboundBoardRow['supplier'];
}): void {
  const preview = packingListSamplePreview(args.request.file.name, args.request.request.mapping);
  const ready = preview?.rows.filter((row) => row.outcome === 'ready') ?? [];
  const packageCounts = ready.length === 0 ? [] : [{ typeKey: 'unit', count: ready.length }];
  const orderNumbers = [
    ...new Set(
      ready
        .map((row) => row.purchaseOrderNumber)
        .filter((orderNumber): orderNumber is string => orderNumber !== null && orderNumber !== ''),
    ),
  ];
  const row: InboundBoardRow = {
    expectedReceiptId: args.result.expectedReceiptId,
    expectedReceiptNumber: args.result.number,
    goodsReceiptId: null,
    goodsReceiptNumber: null,
    supplier: args.supplier,
    expectedArrivalDate: args.request.request.expectedArrivalDate,
    supplierDocumentRef: preview?.supplierDocumentNumber ?? null,
    vehicleRef: args.request.request.vehicleRef,
    lineCount: preview?.lines.length ?? 0,
    declaredUnitCount: packageCountTotal(packageCounts),
    purchaseOrderNumbers: orderNumbers,
    packageCounts,
    arrivedAt: null,
    receivingStartedAt: null,
    confirmedAt: null,
    discrepancyCount: 0,
    isLate: false,
    stage: 'expected',
    stillExpectedLineCount: 0,
    stillExpectedPackageCount: 0,
    stillExpectedSince: null,
    gateStop: null,
  };
  const index = args.boardRows.findIndex(
    (entry) => entry.expectedReceiptId === args.result.expectedReceiptId,
  );
  if (index >= 0) {
    args.boardRows[index] = row;
    return;
  }
  args.boardRows.unshift(row);
}

export const orderImportSampleFiles = {
  clean: 'order-import-clean.csv',
  bad: 'order-import-bad.csv',
  noPrices: 'order-import-no-prices.csv',
  unusedHeaders: 'order-import-unused-headers.csv',
} as const;

/** One committed order, keyed later by source (system key + external number). */
type StoredOrderImport = {
  orderNumber: string;
  purchaseOrderId: string;
  number: string;
  issue: null;
};

export type OrderImportCommits = Map<string, StoredOrderImport>;

/** Kind 41: no sample row uses this id kind (purchase orders use 40). */
const ORDER_IMPORT_ID_KIND = 41;

function orderImportId(index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(ORDER_IMPORT_ID_KIND).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const readyOrderRow = {
  rowNumber: 1,
  orderNumber: 'PO-77',
  itemCode: 'ITEM-001',
  quantity: { value: '10.000', unit: 'PCS' },
  outcome: 'ready' as const,
  issues: [],
};
const newOrder = {
  orderNumber: 'PO-77',
  supplier: {
    id: '0199b2a0-7c31-7abc-8def-030000000000',
    code: 'SUP-001',
    name: 'First Supplier',
  },
  orderDate: '2026-12-08',
  lineCount: 2,
  outcome: 'new' as const,
  existingOrder: null,
};
const cleanOrderPreview: PurchaseOrderImportPreview = {
  headers: ['Order number'],
  rows: [readyOrderRow, { ...readyOrderRow, rowNumber: 2, itemCode: 'ITEM-002' }],
  missingValues: [],
  unusedHeaders: [],
  orders: [newOrder],
  readyCount: 2,
  refusedCount: 0,
  newOrderCount: 1,
  alreadyArrivedCount: 0,
};

function orderImportPreview(fileName: string): PurchaseOrderImportPreview | null {
  if (fileName === orderImportSampleFiles.clean) return cleanOrderPreview;
  if (fileName === orderImportSampleFiles.noPrices) {
    return {
      ...cleanOrderPreview,
      missingValues: [
        // More rows than the notice lists by number; the sample's own table stays at two rows.
        { field: 'unitPrice', rowNumbers: Array.from({ length: 12 }, (_, index) => index + 2) },
        { field: 'currency', rowNumbers: [14] },
        { field: 'expectedDate', rowNumbers: [3, 5] },
      ],
    };
  }
  if (fileName === orderImportSampleFiles.unusedHeaders) {
    return { ...cleanOrderPreview, unusedHeaders: ['Unit prise', 'Remarks'] };
  }
  if (fileName !== orderImportSampleFiles.bad) return null;
  return {
    headers: ['Order number'],
    rows: [
      readyOrderRow,
      {
        ...readyOrderRow,
        rowNumber: 2,
        itemCode: 'ITEM-999',
        outcome: 'refused',
        issues: [
          {
            code: orderImportErrors.itemUnknown.code,
            field: 'itemCode',
            message: orderImportErrors.itemUnknown.message,
            value: 'ITEM-999',
          },
        ],
      },
    ],
    missingValues: [],
    unusedHeaders: [],
    orders: [{ ...newOrder, outcome: 'refused' }],
    readyCount: 1,
    refusedCount: 1,
    newOrderCount: 0,
    alreadyArrivedCount: 0,
  };
}

/** Puts created import orders at the front of the purchase-order list. */
export function recordOrderImportOnList(args: {
  listRows: PurchaseOrderRow[];
  result: OrderImportCommitResult;
  sourceSystemKey: string;
  previewOrders: readonly OrderImportOrder[];
}): void {
  for (const order of args.result.orders) {
    if (order.outcome !== 'created' || order.purchaseOrderId === null) continue;
    const preview = args.previewOrders.find((row) => row.orderNumber === order.orderNumber);
    if (preview === undefined || preview.supplier === null) continue;
    args.listRows.unshift({
      id: order.purchaseOrderId,
      number: order.number,
      revision: 1,
      version: 1,
      supplier: preview.supplier,
      orderDate: preview.orderDate ?? '2026-12-08',
      status: 'confirmed',
      receiptProgress: 'not_received',
      lineCount: preview.lineCount,
      source: { systemKey: args.sourceSystemKey, externalId: order.orderNumber },
    });
  }
}

export function memoryOrderImportTemplate(): OrderImportTemplateOutcome {
  const bytes = new TextEncoder().encode(
    'Order number,Order date,Supplier,Item code,Quantity,Unit\n',
  );
  return { ok: true, bytes: bytes.buffer };
}

export function memoryPreviewOrderImport(
  request: OrderImportFileRequest,
): OrderImportPreviewOutcome {
  const parsed = purchaseOrderImportSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const preview = orderImportPreview(request.file.name);
  return preview ? { ok: true, preview } : writeRefusal(orderImportErrors.fileUnreadable);
}

/**
 * Each order's command id is derived from its source. A repeat of the same
 * system key and external number answers outcome `replayed`.
 */
export function memoryCommitOrderImport(
  commits: OrderImportCommits,
  request: OrderImportFileRequest,
): OrderImportCommitOutcome {
  const parsed = purchaseOrderImportSchema.safeParse(request.request);
  if (!parsed.success) {
    return writeRefusal({
      code: 'WRITE-001',
      message: parsed.error.issues[0]?.message ?? 'Invalid.',
    });
  }
  const preview = orderImportPreview(request.file.name);
  if (!preview) return writeRefusal(orderImportErrors.fileUnreadable);
  if (preview.refusedCount > 0) return writeRefusal(orderImportErrors.rowsRefused);
  const orders: OrderImportCommitResult['orders'] = preview.orders.map((row, index) => {
    const sourceKey = `${parsed.data.sourceSystemKey}:${row.orderNumber}`;
    const prior = commits.get(sourceKey);
    if (prior) {
      return { ...prior, outcome: 'replayed' as const };
    }
    const created: StoredOrderImport = {
      orderNumber: row.orderNumber,
      purchaseOrderId: orderImportId(index + 1),
      number: row.orderNumber,
      issue: null,
    };
    commits.set(sourceKey, created);
    return { ...created, outcome: 'created' as const };
  });
  return { ok: true, result: { orders } };
}
