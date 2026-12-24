import { and, asc, eq, inArray, lte, ne, notExists, notInArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { outboundRecordKinds, type OutboundRecordKind } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { delivery } from './delivery-schema';
import type { DeliveryRow } from './delivery-repository';

/** The delivery needs nothing more, so its reversal may go. */
const finalStatuses = ['delivered', 'ignored', 'marked_posted', 'skipped'] as const;

export interface DueFilter {
  readonly connectionId: string;
  /** The flows that send. */
  readonly flowKeys: readonly OutboundRecordKind[];
  readonly at: Date;
}

/**
 * Due, and no reversal of a delivery that is still open. An original that waits, or stopped, holds
 * its reversal back, so the reversal never overtakes it (design section 8). An ordering key has no
 * other deliveries: routing sends one event of a movement, and a movement is reversed once. The
 * creation times are not compared, because two servers can stamp them out of order.
 */
function isDueHead(tx: AppDatabase, { connectionId, flowKeys, at }: DueFilter) {
  const original = alias(delivery, 'original');
  const openOriginal = tx
    .select({ id: original.id })
    .from(original)
    .where(
      and(
        eq(original.tenantId, delivery.tenantId),
        eq(original.connectionId, delivery.connectionId),
        eq(original.orderingKey, delivery.orderingKey),
        eq(original.sourceMovementId, delivery.orderingKey),
        ne(delivery.sourceMovementId, delivery.orderingKey),
        notInArray(original.status, [...finalStatuses]),
      ),
    );
  return and(
    eq(delivery.connectionId, connectionId),
    inArray(delivery.flowKey, [...flowKeys]),
    or(
      eq(delivery.status, 'queued'),
      and(eq(delivery.status, 'waiting'), lte(delivery.nextAttemptAt, at)),
    ),
    notExists(openOriginal),
  );
}

/** The worker that sent it has stopped: its lease has ended. */
const isInterrupted = ({ connectionId, at }: Pick<DueFilter, 'connectionId' | 'at'>) =>
  and(
    eq(delivery.connectionId, connectionId),
    eq(delivery.status, 'sending'),
    lte(delivery.leaseUntil, at),
  );

/** Locks the deliveries whose turn it is, oldest first. One that a person is changing is left out. */
export function lockDueHeads(
  tx: AppDatabase,
  filter: DueFilter & { readonly limit: number },
): Promise<DeliveryRow[]> {
  return tx
    .select()
    .from(delivery)
    .where(isDueHead(tx, filter))
    .orderBy(asc(delivery.createdAt), asc(delivery.id))
    .limit(filter.limit)
    .for('update', { skipLocked: true });
}

/** Locks the deliveries that a stopped worker left as `sending`, oldest first. */
export function lockInterrupted(
  tx: AppDatabase,
  filter: Pick<DueFilter, 'connectionId' | 'at'>,
): Promise<DeliveryRow[]> {
  return tx
    .select()
    .from(delivery)
    .where(isInterrupted(filter))
    .orderBy(asc(delivery.createdAt), asc(delivery.id))
    .for('update', { skipLocked: true });
}

/** Whether a round would find anything to do. */
export async function hasDueDelivery(tx: AppDatabase, filter: DueFilter): Promise<boolean> {
  const found = await tx
    .select({ id: delivery.id })
    .from(delivery)
    .where(or(isInterrupted(filter), isDueHead(tx, filter)))
    .limit(1);
  return found.length > 0;
}

/** Which of these events have a delivery on these connections that is not finished. */
export async function findEventIdsWithOpenDelivery(
  tx: AppDatabase,
  {
    connectionIds,
    eventIds,
  }: { readonly connectionIds: readonly string[]; readonly eventIds: readonly string[] },
): Promise<string[]> {
  const open = await tx
    .selectDistinct({ eventId: delivery.sourceEventId })
    .from(delivery)
    .where(
      and(
        inArray(delivery.connectionId, [...connectionIds]),
        // Every flow is named, so that the index on (connection, flow, event) finds each event.
        inArray(delivery.flowKey, [...outboundRecordKinds]),
        inArray(delivery.sourceEventId, [...eventIds]),
        notInArray(delivery.status, [...finalStatuses]),
      ),
    );
  return open.map(({ eventId }) => eventId);
}
