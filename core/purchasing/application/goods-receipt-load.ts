import type { AppDatabase } from '@loomtiq/db';
import { findGoodsReceipt, type GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { invalid, notFound, versionConflict } from './errors';

/** The conflict a screen shows when someone else saved first: it names the last saver. */
export function staleDraft(receipt: GoodsReceiptRecord) {
  return versionConflict(receipt, receipt.lastSavedByName);
}

/** The receipt exists and is still a draft. */
export async function loadOpenDraft(tx: AppDatabase, id: string): Promise<GoodsReceiptRecord> {
  const receipt = await findGoodsReceipt(tx, id);
  if (!receipt) {
    throw notFound('Goods receipt', id);
  }
  if (receipt.status !== 'draft') {
    throw invalid('goodsReceiptId', `The goods receipt is already ${receipt.status}.`);
  }
  return receipt;
}

/** The draft the client read: it is still a draft and has the version the client saw. */
export async function loadDraft(
  tx: AppDatabase,
  id: string,
  expectedVersion: number | null,
): Promise<GoodsReceiptRecord> {
  const receipt = await loadOpenDraft(tx, id);
  if (receipt.version !== expectedVersion) {
    throw staleDraft(receipt);
  }
  return receipt;
}
