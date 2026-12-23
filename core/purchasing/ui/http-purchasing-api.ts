import {
  expectedReceiptDetailSchema,
  expectedReceiptResultSchema,
  gatePassPaths,
  gatePassResultSchema,
  gatePassSheetSchema,
  goodsReceiptDetailSchema,
  goodsReceiptResultSchema,
  inboundBoardPageSchema,
  inboundSummarySchema,
  openOrderLinePageSchema,
  openOrderSuppliersSchema,
  packageLabelsSchema,
  orderImportCommitResultSchema,
  orderImportPaths,
  packageWeightPaths,
  packageWeightReasonsSchema,
  packageWeightResultSchema,
  receivedPackagesSchema,
  packingListCommitResultSchema,
  packingListPreviewSchema,
  purchaseOrderDetailSchema,
  purchaseOrderImportPreviewSchema,
  purchaseOrderPageSchema,
  purchasingCommandPaths,
  purchasingImportPaths,
  purchasingReadPaths,
  unloadingResultSchema,
  waitingReadPaths,
  waitingStatusPageSchema,
  type ConfirmGoodsReceiptInput,
  type DiscardGoodsReceiptDraftInput,
  type InboundBoardQuery,
  type IssueGatePassInput,
  type OpenOrderLinesQuery,
  type PackingListTemplateQuery,
  type PurchaseOrderListQuery,
  type RecordPackageWeightInput,
  type RecordUnloadingInput,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import type { z } from 'zod';
import { readWriteFailure, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { postHeldCommand } from './post-held-command';
import { uploadPhoto } from './upload-photo';
import type {
  GatePassApi,
  GatePassWriteResult,
  OrderImportCommitOutcome,
  OrderImportFileRequest,
  OrderImportPreviewOutcome,
  OrderImportTemplateOutcome,
  PackingListCommitOutcome,
  PackingListCommitRequest,
  PackingListPreviewOutcome,
  PackingListPreviewRequest,
  PackageWeightWriteResult,
  PackingListTemplateOutcome,
  PurchasingApi,
  PurchasingEntryApi,
  PurchasingWriteResult,
  UnloadingWriteResult,
} from './purchasing-read-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

function queryString(
  query: InboundBoardQuery | PurchaseOrderListQuery | OpenOrderLinesQuery,
): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) {
      continue;
    }
    // stages is an array; join with "," so the server sees a comma-separated string.
    params.set(name, Array.isArray(value) ? value.join(',') : String(value));
  }
  return params.toString();
}

async function post(send: Send, path: string, command: unknown) {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) } as const;
  }
  return { ok: true, payload: await readWriteSuccessData(response) } as const;
}

async function postCommand<Result>(
  send: Send,
  path: string,
  { command, resultSchema }: { command: unknown; resultSchema: z.ZodType<Result> },
) {
  const posted = await post(send, path, command);
  return posted.ok ? ({ ok: true, result: resultSchema.parse(posted.payload) } as const) : posted;
}

function goodsReceiptPath(path: string, goodsReceiptId: string): string {
  return withPathId(path, '{goodsReceiptId}', goodsReceiptId);
}

async function postGoodsReceipt(
  send: Send,
  path: string,
  command: unknown,
): Promise<PurchasingWriteResult> {
  const posted = await postCommand(send, path, { command, resultSchema: goodsReceiptResultSchema });
  return posted.ok ? { ok: true, receipt: posted.result } : posted;
}

async function postUnloading(
  send: Send,
  command: RecordUnloadingInput,
): Promise<UnloadingWriteResult> {
  const path = goodsReceiptPath(purchasingCommandPaths.recordUnloading, command.goodsReceiptId);
  const posted = await post(send, path, command);
  return posted.ok ? { ok: true, unloading: unloadingResultSchema.parse(posted.payload) } : posted;
}

/** The file is the `file` part; the request travels as JSON in the `payload` part. */
export function packingListForm(request: unknown, file: File): FormData {
  const form = new FormData();
  form.append('file', file);
  form.append('payload', JSON.stringify(request));
  return form;
}

async function packingListTemplate(
  send: Send,
  query: PackingListTemplateQuery,
): Promise<PackingListTemplateOutcome> {
  const params = new URLSearchParams({ supplierId: query.supplierId });
  const response = await send(`${purchasingImportPaths.packingListTemplate}?${params.toString()}`);
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return { ok: true, bytes: await response.arrayBuffer() };
}

async function previewPackingList(
  send: Send,
  { request, file }: PackingListPreviewRequest,
): Promise<PackingListPreviewOutcome> {
  const response = await send(purchasingImportPaths.packingListPreview, {
    method: 'POST',
    body: packingListForm(request, file),
  });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return {
    ok: true,
    preview: packingListPreviewSchema.parse(await readWriteSuccessData(response)),
  };
}

async function commitPackingList(
  send: Send,
  { request, file }: PackingListCommitRequest,
): Promise<PackingListCommitOutcome> {
  const response = await send(purchasingImportPaths.packingList, {
    method: 'POST',
    body: packingListForm(request, file),
  });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return {
    ok: true,
    result: packingListCommitResultSchema.parse(await readWriteSuccessData(response)),
  };
}

async function orderImportTemplate(send: Send): Promise<OrderImportTemplateOutcome> {
  const response = await send(orderImportPaths.template);
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return { ok: true, bytes: await response.arrayBuffer() };
}

async function previewOrderImport(
  send: Send,
  { request, file }: OrderImportFileRequest,
): Promise<OrderImportPreviewOutcome> {
  const response = await send(orderImportPaths.preview, {
    method: 'POST',
    body: packingListForm(request, file),
  });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return {
    ok: true,
    preview: purchaseOrderImportPreviewSchema.parse(await readWriteSuccessData(response)),
  };
}

async function commitOrderImport(
  send: Send,
  { request, file }: OrderImportFileRequest,
): Promise<OrderImportCommitOutcome> {
  const response = await send(orderImportPaths.commit, {
    method: 'POST',
    body: packingListForm(request, file),
  });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) };
  }
  return {
    ok: true,
    result: orderImportCommitResultSchema.parse(await readWriteSuccessData(response)),
  };
}

async function purchaseOrders(send: Send, query: PurchaseOrderListQuery) {
  const response = await send(`${purchasingReadPaths.purchaseOrders}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('The purchase orders could not be loaded.');
  }
  return purchaseOrderPageSchema.parse(await readWriteSuccessData(response));
}

async function loadDetail<T>(
  send: Send,
  path: string,
  parse: { schema: (value: unknown) => T; missingMessage: string },
): Promise<T | null> {
  const response = await send(path);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(parse.missingMessage);
  }
  return parse.schema(await readWriteSuccessData(response));
}

async function inboundBoard(send: Send, query: InboundBoardQuery) {
  const response = await send(`${purchasingReadPaths.inboundBoard}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('The inbound board could not be loaded.');
  }
  return inboundBoardPageSchema.parse(await readWriteSuccessData(response));
}

async function inboundSummary(send: Send) {
  const response = await send(purchasingReadPaths.inboundSummary);
  if (!response.ok) {
    throw new Error('The inbound summary could not be loaded.');
  }
  return inboundSummarySchema.parse(await readWriteSuccessData(response));
}

async function waitingStatus(send: Send, expectedReceiptIds: readonly string[]) {
  const params = new URLSearchParams({ expectedReceiptIds: expectedReceiptIds.join(',') });
  const response = await send(`${waitingReadPaths.status}?${params.toString()}`);
  if (!response.ok) {
    throw new Error('The waiting status could not be loaded.');
  }
  return waitingStatusPageSchema.parse(await readWriteSuccessData(response));
}

async function postGatePass(send: Send, command: IssueGatePassInput): Promise<GatePassWriteResult> {
  return postHeldCommand(send, gatePassPaths.issue, {
    command,
    resultSchema: gatePassResultSchema,
  });
}

function httpGatePassMethods(send: Send): GatePassApi {
  return {
    gatePassSheet: (id) =>
      loadDetail(send, withPathId(gatePassPaths.sheet, '{expectedReceiptId}', id), {
        schema: (value) => gatePassSheetSchema.parse(value),
        missingMessage: 'The gate pass could not be loaded.',
      }),
    issueGatePass: (command) => postGatePass(send, command),
    gatePassByCode: (code) =>
      loadDetail(send, `${gatePassPaths.lookup}?code=${encodeURIComponent(code)}`, {
        schema: (value) => gatePassSheetSchema.parse(value),
        missingMessage: 'The gate pass could not be found.',
      }),
  };
}

function receivedPackages(send: Send, goodsReceiptId: string) {
  const path = withPathId(packageWeightPaths.packages, '{goodsReceiptId}', goodsReceiptId);
  return loadDetail(send, path, {
    schema: (value) => receivedPackagesSchema.parse(value),
    missingMessage: 'The packages could not be loaded.',
  });
}

async function packageWeightReasons(send: Send) {
  const response = await send(packageWeightPaths.reasons);
  if (!response.ok) {
    throw new Error('The package weight reasons could not be loaded.');
  }
  return packageWeightReasonsSchema.parse(await readWriteSuccessData(response));
}

async function recordPackageWeight(
  send: Send,
  command: RecordPackageWeightInput,
): Promise<PackageWeightWriteResult> {
  const path = withPathId(packageWeightPaths.record, '{goodsReceiptId}', command.goodsReceiptId);
  const posted = await postHeldCommand(send, path, {
    command,
    resultSchema: packageWeightResultSchema,
  });
  return posted.ok ? { ok: true, weighing: posted.result } : posted;
}

function packageWeightMethods(send: Send) {
  return {
    receivedPackages: (id: string) => receivedPackages(send, id),
    packageWeightReasons: () => packageWeightReasons(send),
    recordPackageWeight: (command: RecordPackageWeightInput) => recordPackageWeight(send, command),
  };
}

async function openOrderSuppliers(send: Send) {
  const response = await send(purchasingReadPaths.openOrderSuppliers);
  if (!response.ok) {
    throw new Error('The suppliers with open order lines could not be loaded.');
  }
  return openOrderSuppliersSchema.parse(await readWriteSuccessData(response));
}

async function openOrderLines(send: Send, query: OpenOrderLinesQuery) {
  const response = await send(`${purchasingReadPaths.openOrderLines}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('The open order lines could not be loaded.');
  }
  return openOrderLinePageSchema.parse(await readWriteSuccessData(response));
}

function httpEntryMethods(send: Send): PurchasingEntryApi {
  const resultSchema = expectedReceiptResultSchema;
  const receiptPath = (path: string, id: string) => withPathId(path, '{expectedReceiptId}', id);
  return {
    openOrderSuppliers: () => openOrderSuppliers(send),
    openOrderLines: (query) => openOrderLines(send, query),
    saveExpectedReceipt: (command) =>
      postHeldCommand(send, purchasingCommandPaths.expectedReceipt, { command, resultSchema }),
    submitExpectedReceipt: (command) =>
      postHeldCommand(
        send,
        receiptPath(purchasingCommandPaths.submitExpectedReceipt, command.expectedReceiptId),
        { command, resultSchema },
      ),
    voidExpectedReceipt: (command) =>
      postCommand(
        send,
        receiptPath(purchasingCommandPaths.voidExpectedReceipt, command.expectedReceiptId),
        { command, resultSchema },
      ),
  };
}

function httpPurchasingMethods(send: Send, fetchImpl: typeof fetch): PurchasingApi {
  return {
    inboundBoard: (query) => inboundBoard(send, query),
    inboundSummary: () => inboundSummary(send),
    packageLabels: (id) =>
      loadDetail(send, withPathId(purchasingReadPaths.packageLabels, '{expectedReceiptId}', id), {
        schema: (value) => packageLabelsSchema.parse(value),
        missingMessage: 'The package labels could not be loaded.',
      }),
    purchaseOrders: (query) => purchaseOrders(send, query),
    expectedReceipt: (id) =>
      loadDetail(send, withPathId(purchasingReadPaths.expectedReceipt, '{expectedReceiptId}', id), {
        schema: (value) => expectedReceiptDetailSchema.parse(value),
        missingMessage: 'The expected receipt could not be loaded.',
      }),
    purchaseOrder: (id) =>
      loadDetail(send, withPathId(purchasingReadPaths.purchaseOrder, '{purchaseOrderId}', id), {
        schema: (value) => purchaseOrderDetailSchema.parse(value),
        missingMessage: 'The purchase order could not be loaded.',
      }),
    goodsReceipt: (id) =>
      loadDetail(send, withPathId(purchasingReadPaths.goodsReceipt, '{goodsReceiptId}', id), {
        schema: (value) => goodsReceiptDetailSchema.parse(value),
        missingMessage: 'The goods receipt could not be loaded.',
      }),
    waitingStatus: (expectedReceiptIds) => waitingStatus(send, expectedReceiptIds),
    ...httpGatePassMethods(send),
    ...packageWeightMethods(send),
    ...httpEntryMethods(send),
    saveGoodsReceiptDraft: (command: SaveGoodsReceiptDraftInput) =>
      postGoodsReceipt(send, purchasingCommandPaths.goodsReceiptDraft, command),
    confirmGoodsReceipt: (command: ConfirmGoodsReceiptInput) =>
      postGoodsReceipt(
        send,
        goodsReceiptPath(purchasingCommandPaths.confirmGoodsReceipt, command.goodsReceiptId),
        command,
      ),
    discardGoodsReceiptDraft: (command: DiscardGoodsReceiptDraftInput) =>
      postGoodsReceipt(
        send,
        goodsReceiptPath(purchasingCommandPaths.discardGoodsReceiptDraft, command.goodsReceiptId),
        command,
      ),
    recordUnloading: (command: RecordUnloadingInput) => postUnloading(send, command),
    uploadPhoto: (file: File) => uploadPhoto(file, fetchImpl),
    packingListTemplate: (query) => packingListTemplate(send, query),
    previewPackingList: (request) => previewPackingList(send, request),
    commitPackingList: (request) => commitPackingList(send, request),
    orderImportTemplate: () => orderImportTemplate(send),
    previewOrderImport: (request) => previewOrderImport(send, request),
    commitOrderImport: (request) => commitOrderImport(send, request),
  };
}

/** Browser client for the purchasing routes. The shell proxies `/v1` to the api. */
export function httpPurchasingApi(fetchImpl: typeof fetch = fetch): PurchasingApi {
  const send: Send = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      // A multipart body needs the browser's own content type, which carries the boundary.
      headers:
        init.body instanceof FormData
          ? init.headers
          : { 'content-type': 'application/json', ...init.headers },
    });
  return httpPurchasingMethods(send, fetchImpl);
}
