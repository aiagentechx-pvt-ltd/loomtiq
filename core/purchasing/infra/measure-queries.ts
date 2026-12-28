import { and, between, eq, inArray, min } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { goodsReceipt } from './schema';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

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

/** The first unloading start of each of these goods receipts. A receipt with no start is left out. */
export async function findFirstUnloadingStartsOfReceipts(
  tx: AppDatabase,
  goodsReceiptIds: readonly string[],
): Promise<Map<string, Date>> {
  if (goodsReceiptIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      goodsReceiptId: goodsReceiptUnloadingEvent.goodsReceiptId,
      firstStartAt: min(goodsReceiptUnloadingEvent.at),
    })
    .from(goodsReceiptUnloadingEvent)
    .where(
      and(
        inArray(goodsReceiptUnloadingEvent.goodsReceiptId, [...goodsReceiptIds]),
        eq(goodsReceiptUnloadingEvent.action, 'start'),
      ),
    )
    .groupBy(goodsReceiptUnloadingEvent.goodsReceiptId);
  const starts = new Map<string, Date>();
  for (const { goodsReceiptId, firstStartAt } of rows) {
    if (firstStartAt !== null) {
      starts.set(goodsReceiptId, firstStartAt);
    }
  }
  return starts;
}
