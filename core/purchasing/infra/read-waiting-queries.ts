import { and, eq, inArray, min, ne } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { type Money, money } from '@loomtiq/money';
import { expectedReceipt, goodsReceipt, goodsReceiptWaitingCharge } from './schema';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

export interface RecordedWaitingCharge {
  id: string;
  gateVisitId: string;
  gateInAt: Date;
  unloadingStartedAt: Date;
  waitingSeconds: number;
  freeMinutes: number;
  chargeableMinutes: number;
  rate: Money;
  amount: Money;
}

/** The money columns are NOT NULL; the column helper types them as nullable. */
function storedMoney(chargeId: string, amount: string | null, currency: string | null): Money {
  if (amount === null || currency === null) {
    throw new Error(`Waiting charge ${chargeId} has an amount without its currency.`);
  }
  return money(amount, currency);
}

/** The charge recorded when this goods receipt was confirmed, or null when it recorded none. */
export async function findWaitingChargeOf(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<RecordedWaitingCharge | null> {
  const rows = await tx
    .select()
    .from(goodsReceiptWaitingCharge)
    .where(eq(goodsReceiptWaitingCharge.goodsReceiptId, goodsReceiptId))
    .limit(1);
  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    gateVisitId: row.gateVisitId,
    gateInAt: row.gateInAt,
    unloadingStartedAt: row.unloadingStartedAt,
    waitingSeconds: row.waitingSeconds,
    freeMinutes: row.freeMinutes,
    chargeableMinutes: row.chargeableMinutes,
    rate: storedMoney(row.id, row.rateAmount, row.rateCurrency),
    amount: storedMoney(row.id, row.amountAmount, row.amountCurrency),
  };
}

/** The supplier and branch of each of these expected receipts that the caller's scope shows. */
export function findExpectedReceiptParties(tx: AppDatabase, expectedReceiptIds: readonly string[]) {
  return tx
    .select({
      id: expectedReceipt.id,
      supplierId: expectedReceipt.supplierId,
      branchId: expectedReceipt.branchId,
    })
    .from(expectedReceipt)
    .where(inArray(expectedReceipt.id, [...expectedReceiptIds]));
}

/** The earliest unloading start of the goods receipts, not discarded, of each expected receipt. */
export async function findFirstUnloadingStarts(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<Map<string, Date>> {
  const rows = await tx
    .select({
      expectedReceiptId: goodsReceipt.expectedReceiptId,
      firstStartAt: min(goodsReceiptUnloadingEvent.at),
    })
    .from(goodsReceiptUnloadingEvent)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptUnloadingEvent.goodsReceiptId))
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...expectedReceiptIds]),
        ne(goodsReceipt.status, 'discarded'),
        eq(goodsReceiptUnloadingEvent.action, 'start'),
      ),
    )
    .groupBy(goodsReceipt.expectedReceiptId);
  const starts = new Map<string, Date>();
  for (const { expectedReceiptId, firstStartAt } of rows) {
    if (expectedReceiptId !== null && firstStartAt !== null) {
      starts.set(expectedReceiptId, firstStartAt);
    }
  }
  return starts;
}

/** The ids, among these expected receipts, that have a confirmed goods receipt. */
export async function findConfirmedExpectedReceiptIds(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ expectedReceiptId: goodsReceipt.expectedReceiptId })
    .from(goodsReceipt)
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    );
  return new Set(rows.flatMap(({ expectedReceiptId }) => expectedReceiptId ?? []));
}
