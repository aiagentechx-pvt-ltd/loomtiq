import {
  expectedReceiptDetailSchema,
  goodsReceiptDetailSchema,
  goodsReceiptResultSchema,
  inboundBoardPageSchema,
  inboundSummarySchema,
  purchaseOrderDetailSchema,
  purchasingCommandPaths,
  purchasingReadPaths,
  unloadingResultSchema,
  waitingReadPaths,
  waitingStatusPageSchema,
  type ConfirmGoodsReceiptInput,
  type DiscardGoodsReceiptDraftInput,
  type InboundBoardQuery,
  type RecordUnloadingInput,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { readWriteFailure, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { uploadPhoto } from './upload-photo';
import type {
  PurchasingApi,
  PurchasingWriteResult,
  UnloadingWriteResult,
} from './purchasing-read-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

function queryString(query: InboundBoardQuery): string {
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

async function postCommand(
  send: Send,
  path: string,
  command: unknown,
): Promise<PurchasingWriteResult> {
  const posted = await post(send, path, command);
  return posted.ok ? { ok: true, receipt: goodsReceiptResultSchema.parse(posted.payload) } : posted;
}

async function postUnloading(
  send: Send,
  command: RecordUnloadingInput,
): Promise<UnloadingWriteResult> {
  const path = withPathId(
    purchasingCommandPaths.recordUnloading,
    '{goodsReceiptId}',
    command.goodsReceiptId,
  );
  const posted = await post(send, path, command);
  return posted.ok ? { ok: true, unloading: unloadingResultSchema.parse(posted.payload) } : posted;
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

/** Browser client for the purchasing routes. The shell proxies `/v1` to the api. */
export function httpPurchasingApi(fetchImpl: typeof fetch = fetch): PurchasingApi {
  const send: Send = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    inboundBoard: (query) => inboundBoard(send, query),
    inboundSummary: () => inboundSummary(send),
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
    saveGoodsReceiptDraft: (command: SaveGoodsReceiptDraftInput) =>
      postCommand(send, purchasingCommandPaths.goodsReceiptDraft, command),
    confirmGoodsReceipt: (command: ConfirmGoodsReceiptInput) =>
      postCommand(
        send,
        withPathId(
          purchasingCommandPaths.confirmGoodsReceipt,
          '{goodsReceiptId}',
          command.goodsReceiptId,
        ),
        command,
      ),
    discardGoodsReceiptDraft: (command: DiscardGoodsReceiptDraftInput) =>
      postCommand(
        send,
        withPathId(
          purchasingCommandPaths.discardGoodsReceiptDraft,
          '{goodsReceiptId}',
          command.goodsReceiptId,
        ),
        command,
      ),
    recordUnloading: (command: RecordUnloadingInput) => postUnloading(send, command),
    uploadPhoto: (file: File) => uploadPhoto(file, fetchImpl),
  };
}
