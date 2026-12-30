import { and, asc, eq, gt, gte, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { outboxEvent } from './outbox-schema';

export interface NewOutboxEvent {
  /** Also the event id in the payload. */
  readonly id: string;
  readonly branchId: string;
  readonly eventName: string;
  readonly requestId: string;
  readonly payload: unknown;
}

/** Stores one event, stamped with the instant of the command that it tells of. */
export async function insertOutboxEvent(
  tx: AppDatabase,
  stamp: WriteStamp,
  event: NewOutboxEvent,
): Promise<void> {
  await tx.insert(outboxEvent).values({ ...event, ...stampInsert(stamp) });
}

/** Where a reader stands: right after the event with this id, written at this instant. */
export interface OutboxPosition {
  readonly createdAt: Date;
  readonly id: string;
}

export interface OutboxEventRow extends OutboxPosition {
  readonly eventName: string;
  readonly payload: unknown;
}

/** The oldest events after a position in the caller's branches, at most `limit`. Null reads from the first one. */
export function findOutboxEvents(
  tx: AppDatabase,
  { after, limit }: { readonly after: OutboxPosition | null; readonly limit: number },
): Promise<OutboxEventRow[]> {
  return tx
    .select({
      id: outboxEvent.id,
      createdAt: outboxEvent.createdAt,
      eventName: outboxEvent.eventName,
      payload: outboxEvent.payload,
    })
    .from(outboxEvent)
    .where(
      after === null
        ? undefined
        : and(
            // Repeats the first term of the comparison below, so that created_at is an index condition.
            gte(outboxEvent.createdAt, after.createdAt),
            or(
              gt(outboxEvent.createdAt, after.createdAt),
              and(eq(outboxEvent.createdAt, after.createdAt), gt(outboxEvent.id, after.id)),
            ),
          ),
    )
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(limit);
}
