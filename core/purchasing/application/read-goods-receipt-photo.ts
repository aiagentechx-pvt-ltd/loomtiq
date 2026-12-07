import { openRecordAttachment, type ObjectStorage } from '@loomtiq/files';
import { findReceiptHeader } from '../infra/read-queries';
import { notFound } from './errors';
import { receiptRecord } from './goods-receipt-photos';
import { readInScope, type PurchasingReadCaller } from './read-support';

export interface GoodsReceiptPhoto {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly name: string;
}

/**
 * The bytes of one file held by a goods receipt the caller's scope can see. A receipt that is out
 * of scope, a file held by another record and a file whose bytes are gone are all not found.
 */
export async function readGoodsReceiptPhoto(
  caller: PurchasingReadCaller,
  storage: ObjectStorage,
  target: { goodsReceiptId: string; fileId: string },
): Promise<GoodsReceiptPhoto> {
  const { goodsReceiptId, fileId } = target;
  const file = await readInScope(caller, async (tx) => {
    if (!(await findReceiptHeader(tx, goodsReceiptId))) {
      return null;
    }
    return openRecordAttachment(tx, receiptRecord(goodsReceiptId), fileId);
  });
  const stored = file ? await storage.get(file.key) : null;
  if (!file || !stored) {
    throw notFound('Goods receipt photo', fileId);
  }
  return { body: stored.body, contentType: file.contentType, name: file.name };
}
