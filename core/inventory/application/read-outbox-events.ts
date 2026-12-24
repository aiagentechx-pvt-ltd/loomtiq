import { z } from 'zod';
import {
  inventoryEventNames,
  statusChangedEventSchema,
  stockMovedEventSchema,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  findOutboxEvents,
  findOutboxEventsByIds,
  type OutboxEventRow,
} from '../infra/outbox-queries';

const OUTBOX_READ_MAX = 500;

const storedEventSchema = z.discriminatedUnion('eventName', [
  z.object({
    eventName: z.literal(inventoryEventNames.stockMoved),
    payload: stockMovedEventSchema,
  }),
  z.object({
    eventName: z.literal(inventoryEventNames.statusChanged),
    payload: statusChangedEventSchema,
  }),
]);

/** An event about a posted movement, with its payload checked. */
export type OutboxEvent = z.infer<typeof storedEventSchema> & {
  readonly eventId: string;
  readonly branchId: string;
  /** The posted instant. */
  readonly occurredAt: Date;
};

/**
 * The events posted at or after `since` in the caller's branches, oldest first, at most `limit`
 * (500 at most). To read on within one pass, call again with the last event's `occurredAt`: that
 * instant is read once more, so tell events apart by `eventId` and keep `limit` above the events
 * one instant can hold. Start each new pass some minutes before the last event read, because a
 * slow posting can commit after one with a later instant (design/integration-design.md §4).
 */
export async function readOutboxEvents(
  tx: AppDatabase,
  range: { readonly since: Date; readonly limit: number },
): Promise<OutboxEvent[]> {
  if (range.limit < 1 || range.limit > OUTBOX_READ_MAX) {
    throw new Error(
      `readOutboxEvents limit must be 1 to ${OUTBOX_READ_MAX}, received ${range.limit}.`,
    );
  }
  const rows = await findOutboxEvents(tx, range);
  return rows.map(outboxEventOf);
}

/**
 * The events with these ids in the caller's branches, in no set order. An id that is unknown or
 * belongs to another branch is left out. Throws when a stored event does not fit its schema.
 * The caller bounds the number of ids.
 */
export async function readOutboxEventsByIds(
  tx: AppDatabase,
  eventIds: readonly string[],
): Promise<OutboxEvent[]> {
  const rows = await findOutboxEventsByIds(tx, eventIds);
  return rows.map(outboxEventOf);
}

function outboxEventOf(row: OutboxEventRow): OutboxEvent {
  const parsed = storedEventSchema.safeParse(row);
  if (!parsed.success) {
    throw new Error(`Outbox event ${row.id} (${row.eventName}) does not fit its schema.`, {
      cause: parsed.error,
    });
  }
  return {
    ...parsed.data,
    eventId: row.id,
    branchId: row.branchId,
    occurredAt: row.createdAt,
  };
}
