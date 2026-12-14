import { asc, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { UnloadingAction } from '../domain/unloading-state';
import { goodsReceipt } from './schema';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

export interface UnloadingEventRecord {
  action: UnloadingAction;
  at: Date;
  reason: string | null;
  byId: string;
  byName: string;
}

export interface NewUnloadingEvent {
  goodsReceipt: { id: string; branchId: string };
  action: UnloadingAction;
  reason: string | null;
  by: { id: string; name: string };
  stamp: WriteStamp;
}

/** Holds the receipt row until the transaction ends, so two actions cannot both read the same state. */
export async function lockGoodsReceipt(tx: AppDatabase, goodsReceiptId: string): Promise<void> {
  await tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(eq(goodsReceipt.id, goodsReceiptId))
    .for('update');
}

export async function insertUnloadingEvent(
  tx: AppDatabase,
  event: NewUnloadingEvent,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptUnloadingEvent).values({
    ...stampInsert({ ...event.stamp, version: 1 }),
    id,
    branchId: event.goodsReceipt.branchId,
    goodsReceiptId: event.goodsReceipt.id,
    action: event.action,
    at: event.stamp.at,
    reason: event.reason,
    byId: event.by.id,
    byName: event.by.name,
  });
  return id;
}

/** The receipt's events in the order they happened; the id breaks a tie in the same millisecond. */
export function findUnloadingEvents(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<UnloadingEventRecord[]> {
  return tx
    .select({
      action: goodsReceiptUnloadingEvent.action,
      at: goodsReceiptUnloadingEvent.at,
      reason: goodsReceiptUnloadingEvent.reason,
      byId: goodsReceiptUnloadingEvent.byId,
      byName: goodsReceiptUnloadingEvent.byName,
    })
    .from(goodsReceiptUnloadingEvent)
    .where(eq(goodsReceiptUnloadingEvent.goodsReceiptId, goodsReceiptId))
    .orderBy(asc(goodsReceiptUnloadingEvent.at), asc(goodsReceiptUnloadingEvent.id));
}
