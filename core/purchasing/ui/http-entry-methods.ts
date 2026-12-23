import type { z } from 'zod';
import {
  expectedReceiptResultSchema,
  openOrderLinePageSchema,
  openOrderSuppliersSchema,
  packageTypesSchema,
  purchasingCommandPaths,
  purchasingReadPaths,
  type OpenOrderLinesQuery,
} from '@loomtiq/contracts';
import { readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import { postHeldCommand } from './post-held-command';
import type { PurchasingEntryApi } from './purchasing-read-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

/** One read of the entry screen; `failed` is the message when the server does not answer it. */
async function readForEntry<Result>(
  send: Send,
  path: string,
  { schema, failed }: { schema: z.ZodType<Result>; failed: string },
): Promise<Result> {
  const response = await send(path);
  if (!response.ok) {
    throw new Error(failed);
  }
  return schema.parse(await readWriteSuccessData(response));
}

function openLinesParams({ supplierId, pageSize, pageToken }: OpenOrderLinesQuery): string {
  const params = new URLSearchParams({ supplierId, pageSize: String(pageSize) });
  if (pageToken !== undefined) {
    params.set('pageToken', pageToken);
  }
  return params.toString();
}

/** The reads and commands of entering an expected receipt. */
export function httpEntryMethods(send: Send): PurchasingEntryApi {
  const resultSchema = expectedReceiptResultSchema;
  const receiptPath = (path: string, id: string) => withPathId(path, '{expectedReceiptId}', id);
  return {
    openOrderSuppliers: () =>
      readForEntry(send, purchasingReadPaths.openOrderSuppliers, {
        schema: openOrderSuppliersSchema,
        failed: 'The suppliers with open order lines could not be loaded.',
      }),
    openOrderLines: (query) =>
      readForEntry(send, `${purchasingReadPaths.openOrderLines}?${openLinesParams(query)}`, {
        schema: openOrderLinePageSchema,
        failed: 'The open order lines could not be loaded.',
      }),
    packageTypes: () =>
      readForEntry(send, purchasingReadPaths.packageTypes, {
        schema: packageTypesSchema,
        failed: 'The package types could not be loaded.',
      }),
    saveExpectedReceipt: (command) =>
      postHeldCommand(send, purchasingCommandPaths.expectedReceipt, { command, resultSchema }),
    submitExpectedReceipt: (command) =>
      postHeldCommand(
        send,
        receiptPath(purchasingCommandPaths.submitExpectedReceipt, command.expectedReceiptId),
        { command, resultSchema },
      ),
    voidExpectedReceipt: (command) =>
      postHeldCommand(
        send,
        receiptPath(purchasingCommandPaths.voidExpectedReceipt, command.expectedReceiptId),
        { command, resultSchema },
      ),
  };
}
