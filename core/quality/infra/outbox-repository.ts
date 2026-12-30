import { and, asc, eq, inArray } from 'drizzle-orm';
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

export interface OutboxEventRow {
  readonly id: string;
  /** The instant of the command that the event tells of. */
  readonly createdAt: Date;
  readonly eventName: string;
  readonly payload: unknown;
}

const eventColumns = {
  id: outboxEvent.id,
  createdAt: outboxEvent.createdAt,
  eventName: outboxEvent.eventName,
  payload: outboxEvent.payload,
};

/** These events, oldest first. */
export function findOutboxEventsByIds(
  tx: AppDatabase,
  eventIds: readonly string[],
): Promise<OutboxEventRow[]> {
  return tx
    .select(eventColumns)
    .from(outboxEvent)
    .where(inArray(outboxEvent.id, [...eventIds]))
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id));
}

/** The events with this name of these requests. A request without one is left out. */
export async function findEventsOfRequests(
  tx: AppDatabase,
  eventName: string,
  requestIds: readonly string[],
): Promise<OutboxEventRow[]> {
  if (requestIds.length === 0) {
    return [];
  }
  return tx
    .select(eventColumns)
    .from(outboxEvent)
    .where(
      and(eq(outboxEvent.eventName, eventName), inArray(outboxEvent.requestId, [...requestIds])),
    );
}
