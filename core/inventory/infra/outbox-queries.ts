import { asc, gte, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { outboxEvent } from './outbox-schema';

export interface OutboxEventRow {
  readonly id: string;
  readonly eventName: string;
  readonly branchId: string;
  readonly createdAt: Date;
  readonly payload: unknown;
}

const outboxEventColumns = {
  id: outboxEvent.id,
  eventName: outboxEvent.eventName,
  branchId: outboxEvent.branchId,
  createdAt: outboxEvent.createdAt,
  payload: outboxEvent.payload,
};

/** The oldest events posted at or after `since`, in the caller's branches, at most `limit` of them. */
export function findOutboxEvents(
  tx: AppDatabase,
  { since, limit }: { readonly since: Date; readonly limit: number },
): Promise<OutboxEventRow[]> {
  return tx
    .select(outboxEventColumns)
    .from(outboxEvent)
    .where(gte(outboxEvent.createdAt, since))
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(limit);
}

/** The events with these ids in the caller's branches, in no set order. */
export function findOutboxEventsByIds(
  tx: AppDatabase,
  eventIds: readonly string[],
): Promise<OutboxEventRow[]> {
  return tx
    .select(outboxEventColumns)
    .from(outboxEvent)
    .where(inArray(outboxEvent.id, [...eventIds]));
}
