import { and, between, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { goodsReceipt } from './schema';

export interface ConfirmedReceipt {
  readonly id: string;
  readonly expectedReceiptId: string | null;
  readonly businessDate: string;
  readonly confirmedOn: string;
  readonly confirmedAt: Date;
  /** Null when nothing was accepted, so no stock was posted. */
  readonly movementId: string | null;
}

/** The goods receipts of one branch confirmed on these business dates, both ends included. */
export async function findReceiptsConfirmedBetween(
  tx: AppDatabase,
  asked: { branchId: string; from: string; to: string },
): Promise<ConfirmedReceipt[]> {
  const rows = await tx
    .select({
      id: goodsReceipt.id,
      expectedReceiptId: goodsReceipt.expectedReceiptId,
      businessDate: goodsReceipt.businessDate,
      confirmedOn: goodsReceipt.confirmedOn,
      confirmedAt: goodsReceipt.confirmedAt,
      movementId: goodsReceipt.movementId,
    })
    .from(goodsReceipt)
    .where(
      and(
        eq(goodsReceipt.branchId, asked.branchId),
        between(goodsReceipt.confirmedOn, asked.from, asked.to),
      ),
    );
  return rows.map(({ confirmedOn, confirmedAt, ...row }) => {
    // A confirm stores both; the columns are nullable for the receipts that are not confirmed.
    if (confirmedOn === null || confirmedAt === null) {
      throw new Error(`Goods receipt ${row.id} has a confirmation date without its instant.`);
    }
    return { ...row, confirmedOn, confirmedAt };
  });
}
