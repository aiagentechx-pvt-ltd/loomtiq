import { asc, gte } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { outboxEvent } from './outbox-schema';

export interface OutboxEventRow {
  readonly id: string;
  readonly eventName: string;
  readonly branchId: string;
  readonly createdAt: Date;
  readonly payload: unknown;
}

/** The oldest events posted at or after `since`, in the caller's branches, at most `limit` of them. */
export function findOutboxEvents(
  tx: AppDatabase,
  { since, limit }: { readonly since: Date; readonly limit: number },
): Promise<OutboxEventRow[]> {
  return tx
    .select({
      id: outboxEvent.id,
      eventName: outboxEvent.eventName,
      branchId: outboxEvent.branchId,
      createdAt: outboxEvent.createdAt,
      payload: outboxEvent.payload,
    })
    .from(outboxEvent)
    .where(gte(outboxEvent.createdAt, since))
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(limit);
}
