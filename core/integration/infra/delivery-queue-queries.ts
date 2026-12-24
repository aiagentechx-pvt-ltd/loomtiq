import { and, asc, eq, inArray, lt, lte, notExists, notInArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { OutboundRecordKind } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { delivery } from './delivery-schema';
import type { DeliveryRow } from './delivery-repository';

/** The delivery needs nothing more, so the next one of its key may go. */
const finalStatuses = ['delivered', 'ignored', 'marked_posted', 'skipped'] as const;

export interface DueFilter {
  readonly connectionId: string;
  /** The flows that send. */
  readonly flowKeys: readonly OutboundRecordKind[];
  readonly at: Date;
}

/**
 * Due, and the oldest delivery of its ordering key that is not final. One that waits, or stopped,
 * holds back the ones after it: a reversal never overtakes its original (design section 8).
 */
function isDueHead(tx: AppDatabase, { connectionId, flowKeys, at }: DueFilter) {
  const earlier = alias(delivery, 'earlier');
  const unfinishedEarlier = tx
    .select({ id: earlier.id })
    .from(earlier)
    .where(
      and(
        eq(earlier.tenantId, delivery.tenantId),
        eq(earlier.connectionId, delivery.connectionId),
        eq(earlier.orderingKey, delivery.orderingKey),
        notInArray(earlier.status, [...finalStatuses]),
        or(
          lt(earlier.createdAt, delivery.createdAt),
          and(eq(earlier.createdAt, delivery.createdAt), lt(earlier.id, delivery.id)),
        ),
      ),
    );
  return and(
    eq(delivery.connectionId, connectionId),
    inArray(delivery.flowKey, [...flowKeys]),
    or(
      eq(delivery.status, 'queued'),
      and(eq(delivery.status, 'waiting'), lte(delivery.nextAttemptAt, at)),
    ),
    notExists(unfinishedEarlier),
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
