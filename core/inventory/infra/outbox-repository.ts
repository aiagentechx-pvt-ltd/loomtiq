import { and, inArray, lt } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { outboxEvent } from './outbox-schema';

export interface NewOutboxEvent {
  /** Also the event id in the payload. */
  readonly id: string;
  readonly branchId: string;
  readonly eventName: string;
  readonly movementId: string;
  readonly orderingKey: string;
  readonly payload: unknown;
}

/** Stores the events in one insert, stamped with the posting's instant. */
export async function insertOutboxEvents(
  tx: AppDatabase,
  stamp: WriteStamp,
  events: readonly NewOutboxEvent[],
): Promise<void> {
  await tx.insert(outboxEvent).values(events.map((event) => ({ ...event, ...stampInsert(stamp) })));
}

/** Deletes these events, but none posted at or after `postedBefore`. Returns the posted instants of those that went. */
export async function deleteOutboxEvents(
  tx: AppDatabase,
  { eventIds, postedBefore }: { readonly eventIds: readonly string[]; readonly postedBefore: Date },
): Promise<Date[]> {
  const deleted = await tx
    .delete(outboxEvent)
    .where(and(inArray(outboxEvent.id, [...eventIds]), lt(outboxEvent.createdAt, postedBefore)))
    .returning({ createdAt: outboxEvent.createdAt });
  return deleted.map(({ createdAt }) => createdAt);
}
