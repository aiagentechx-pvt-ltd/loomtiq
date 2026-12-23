import type { AppDatabase } from '@loomtiq/db';
import { findGoodsReceipt, type GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { invalid, notFound, versionConflict } from './errors';

/** The conflict a screen shows when someone else saved first: it names the last saver. */
export function staleDraft(receipt: GoodsReceiptRecord) {
  return versionConflict(receipt, receipt.lastSavedByName);
}

/**
 * An open draft of the active branch. A draft of another branch is not found: a confirm takes its
 * number and posts its stock at the active branch, so it would book the goods at the wrong one.
 */
export async function loadOpenDraft(
  tx: AppDatabase,
  id: string,
  branchId: string,
): Promise<GoodsReceiptRecord> {
  const receipt = await findGoodsReceipt(tx, id);
  if (!receipt || receipt.branchId !== branchId) {
    throw notFound('Goods receipt', id);
  }
  if (receipt.status !== 'draft') {
    throw invalid('goodsReceiptId', `The goods receipt is already ${receipt.status}.`);
  }
  return receipt;
}

/** The draft the client read: an open draft of the branch, at the version the client saw. */
export async function loadDraft(
  tx: AppDatabase,
  read: { goodsReceiptId: string; branchId: string; expectedVersion: number | null },
): Promise<GoodsReceiptRecord> {
  const receipt = await loadOpenDraft(tx, read.goodsReceiptId, read.branchId);
  if (receipt.version !== read.expectedVersion) {
    throw staleDraft(receipt);
  }
  return receipt;
}
