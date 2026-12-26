import {
  gatePassResultSchema,
  gatePassSheetSchema,
  packingListCommitResultSchema,
  packingListPreviewSchema,
  supplierPortalErrors,
  supplierPortalHomeSchema,
  supplierPortalOrderDetailSchema,
  supplierPortalPaths,
  type IssueGatePassInput,
} from '@loomtiq/contracts';
import { readWriteFailure, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { packingListForm } from './http-purchasing-api';
import { postHeldCommand } from './post-held-command';
import { readImportRefusal } from './read-import-refusal';
import type {
  GatePassWriteResult,
  PackingListCommitOutcome,
  PackingListPreviewOutcome,
  PackingListTemplateOutcome,
} from './purchasing-read-api';
import {
  SupplierPortalRateLimitedError,
  type SupplierPackingListCommitRequest,
  type SupplierPackingListPreviewRequest,
  type SupplierPortalApi,
} from './supplier-portal-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;

async function readData(response: Response, failureMessage: string): Promise<unknown> {
  if (response.status === HTTP_TOO_MANY_REQUESTS) {
    throw new SupplierPortalRateLimitedError(supplierPortalErrors.rateLimited.message);
  }
  if (!response.ok) {
    throw new Error(failureMessage);
  }
  return readWriteSuccessData(response);
}

async function packingListTemplate(send: Send): Promise<PackingListTemplateOutcome> {
  const response = await send(supplierPortalPaths.packingListTemplate);
  return response.ok
    ? { ok: true, bytes: await response.arrayBuffer() }
    : { ok: false, failure: await readWriteFailure(response) };
}

async function previewPackingList(
  send: Send,
  body: SupplierPackingListPreviewRequest,
): Promise<PackingListPreviewOutcome> {
  const response = await send(supplierPortalPaths.packingListPreview, {
    method: 'POST',
    body: packingListForm(body.request, body.file),
  });
  return response.ok
    ? { ok: true, preview: packingListPreviewSchema.parse(await readWriteSuccessData(response)) }
    : { ok: false, failure: await readWriteFailure(response) };
}

async function commitPackingList(
  send: Send,
  body: SupplierPackingListCommitRequest,
): Promise<PackingListCommitOutcome> {
  const response = await send(supplierPortalPaths.packingListCommit, {
    method: 'POST',
    body: packingListForm(body.request, body.file),
  });
  return response.ok
    ? {
        ok: true,
        result: packingListCommitResultSchema.parse(await readWriteSuccessData(response)),
      }
    : { ok: false, failure: await readImportRefusal(response) };
}

async function gatePassSheet(send: Send, expectedReceiptId: string) {
  const path = withPathId(
    supplierPortalPaths.gatePassSheet,
    '{expectedReceiptId}',
    expectedReceiptId,
  );
  const response = await send(path);
  if (response.status === HTTP_NOT_FOUND) {
    return null;
  }
  return gatePassSheetSchema.parse(await readData(response, 'The gate pass could not be loaded.'));
}

async function issueGatePass(
  send: Send,
  command: IssueGatePassInput,
): Promise<GatePassWriteResult> {
  return postHeldCommand(send, supplierPortalPaths.gatePassIssue, {
    command,
    resultSchema: gatePassResultSchema,
  });
}

async function order(send: Send, purchaseOrderId: string) {
  const path = withPathId(supplierPortalPaths.order, '{purchaseOrderId}', purchaseOrderId);
  const response = await send(path);
  if (response.status === HTTP_NOT_FOUND) {
    return null;
  }
  return supplierPortalOrderDetailSchema.parse(
    await readData(response, 'The purchase order could not be loaded.'),
  );
}

async function home(send: Send) {
  const response = await send(supplierPortalPaths.home);
  return supplierPortalHomeSchema.parse(
    await readData(response, 'The supplier home could not be loaded.'),
  );
}

function httpPortalMethods(send: Send): SupplierPortalApi {
  return {
    home: () => home(send),
    order: (purchaseOrderId) => order(send, purchaseOrderId),
    packingListTemplate: () => packingListTemplate(send),
    previewPackingList: (body) => previewPackingList(send, body),
    commitPackingList: (body) => commitPackingList(send, body),
    gatePassSheet: (expectedReceiptId) => gatePassSheet(send, expectedReceiptId),
    issueGatePass: (command) => issueGatePass(send, command),
  };
}

/** Browser client for the supplier portal routes. The shell proxies `/v1` to the api. */
export function httpSupplierPortalApi(fetchImpl: typeof fetch = fetch): SupplierPortalApi {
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
  return httpPortalMethods(send);
}
