import { and, asc, eq, gt, gte, inArray, lt, or } from 'drizzle-orm';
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

/** Which event, of which branch, posted when. Its payload can be large, so it is not read. */
export type OutboxEventKey = Omit<OutboxEventRow, 'eventName' | 'payload'>;

/** The oldest events posted before `postedBefore` that come after the event `after`, at most `limit` of them. */
export function findExpiredOutboxEvents(
  tx: AppDatabase,
  {
    postedBefore,
    after,
    limit,
  }: {
    readonly postedBefore: Date;
    readonly after: OutboxEventKey | undefined;
    readonly limit: number;
  },
): Promise<OutboxEventKey[]> {
  return tx
    .select({
      id: outboxEvent.id,
      branchId: outboxEvent.branchId,
      createdAt: outboxEvent.createdAt,
    })
    .from(outboxEvent)
    .where(
      and(
        lt(outboxEvent.createdAt, postedBefore),
        // Repeats the first term of the comparison below, so that created_at is an index condition.
        after && gte(outboxEvent.createdAt, after.createdAt),
        after &&
          or(
            gt(outboxEvent.createdAt, after.createdAt),
            and(eq(outboxEvent.createdAt, after.createdAt), gt(outboxEvent.id, after.id)),
          ),
      ),
    )
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(limit);
}
