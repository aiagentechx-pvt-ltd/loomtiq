import { and, eq, notExists } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceipt, goodsReceipt } from './schema';

/**
 * The submitted expected receipts of a branch that have no confirmed goods receipt. The confirmed ones
 * are left out here, because their expected receipt keeps the status `submitted`.
 */
export function findUnconfirmedReceipts(tx: AppDatabase, branchId: string) {
  const confirmed = tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(
      and(
        eq(goodsReceipt.expectedReceiptId, expectedReceipt.id),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    );
  return tx
    .select({ id: expectedReceipt.id, expectedArrivalDate: expectedReceipt.expectedArrivalDate })
    .from(expectedReceipt)
    .where(
      and(
        eq(expectedReceipt.branchId, branchId),
        eq(expectedReceipt.status, 'submitted'),
        notExists(confirmed),
      ),
    );
}
