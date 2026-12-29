import { and, eq, gte, inArray, ne } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { UnloadingFact } from '../domain/unloading-state';
import { goodsReceipt, goodsReceiptWaitingCharge } from './schema';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

export interface NewWaitingCharge {
  id: string;
  goodsReceipt: { id: string; branchId: string };
  gateVisitId: string;
  gateInAt: Date;
  unloadingStartedAt: Date;
  waitingSeconds: number;
  freeMinutes: number;
  chargeableMinutes: number;
  rate: { amount: string; currency: string };
  amount: { amount: string; currency: string };
  stamp: WriteStamp;
}

/** Stores the charge unless the visit already has one; says whether a row was written. */
export async function insertWaitingCharge(
  tx: AppDatabase,
  charge: NewWaitingCharge,
): Promise<boolean> {
  const inserted = await tx
    .insert(goodsReceiptWaitingCharge)
    .values({
      ...stampInsert({ ...charge.stamp, version: 1 }),
      id: charge.id,
      branchId: charge.goodsReceipt.branchId,
      goodsReceiptId: charge.goodsReceipt.id,
      gateVisitId: charge.gateVisitId,
      gateInAt: charge.gateInAt,
      unloadingStartedAt: charge.unloadingStartedAt,
      waitingSeconds: charge.waitingSeconds,
      freeMinutes: charge.freeMinutes,
      chargeableMinutes: charge.chargeableMinutes,
      rateAmount: charge.rate.amount,
      rateCurrency: charge.rate.currency,
      amountAmount: charge.amount.amount,
      amountCurrency: charge.amount.currency,
    })
    .onConflictDoNothing({
      target: [goodsReceiptWaitingCharge.tenantId, goodsReceiptWaitingCharge.gateVisitId],
    })
    .returning({ id: goodsReceiptWaitingCharge.id });
  return inserted.length > 0;
}

/**
 * The unloading events of every goods receipt, not discarded, of these expected receipts, one list
 * per receipt. Events before `notBefore` are left out when that instant is given.
 */
export async function findVisitUnloadingEvents(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
  notBefore?: Date,
): Promise<UnloadingFact[][]> {
  const rows = await tx
    .select({
      goodsReceiptId: goodsReceiptUnloadingEvent.goodsReceiptId,
      action: goodsReceiptUnloadingEvent.action,
      at: goodsReceiptUnloadingEvent.at,
    })
    .from(goodsReceiptUnloadingEvent)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptUnloadingEvent.goodsReceiptId))
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...expectedReceiptIds]),
        ne(goodsReceipt.status, 'discarded'),
        ...(notBefore ? [gte(goodsReceiptUnloadingEvent.at, notBefore)] : []),
      ),
    );
  const byReceipt = new Map<string, UnloadingFact[]>();
  for (const { goodsReceiptId, ...fact } of rows) {
    byReceipt.set(goodsReceiptId, [...(byReceipt.get(goodsReceiptId) ?? []), fact]);
  }
  return [...byReceipt.values()];
}
