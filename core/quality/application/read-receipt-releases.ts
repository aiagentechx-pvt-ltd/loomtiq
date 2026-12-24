import type { AppDatabase } from '@loomtiq/db';
import { findReceiptReleases, type ReceiptRelease } from '../infra/measure-queries';

/** How a request names the goods receipt it came from. */
const GOODS_RECEIPT = { module: 'purchasing', type: 'goods_receipt' } as const;

/**
 * For each goods receipt that has inspection requests: how many are still open, and when its lots
 * were last released. The host wires this as purchasing's answer to when a receipt became stock.
 */
export function readReceiptReleases(
  tx: AppDatabase,
  wanted: { branchId: string; goodsReceiptIds: readonly string[] },
): Promise<ReadonlyMap<string, ReceiptRelease>> {
  return findReceiptReleases(tx, {
    ...GOODS_RECEIPT,
    branchId: wanted.branchId,
    ids: wanted.goodsReceiptIds,
  });
}
