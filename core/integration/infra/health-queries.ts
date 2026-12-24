import { and, count, desc, eq, gte, inArray } from 'drizzle-orm';
import { errorQueueStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { FlowRow } from './connection-repository';
import { delivery } from './delivery-schema';
import type { DeliveryRow } from './delivery-repository';
import { flow } from './schema';

/** A flow, with what it sent. */
export type FlowWithSent = Pick<FlowRow, 'connectionId' | 'flowKey' | 'state'> & {
  /** Null when it sent nothing yet. */
  readonly lastSentAt: Date | null;
  /** Documents sent since the instant that is asked for. Null when there were none. */
  readonly sentCount: number | null;
};

/**
 * Every flow the caller may see, with when it sent its last document and how many since an instant.
 * A delivered row is never changed again, so its update is when it was sent. Each flow looks its rows
 * up in the index: grouping all of them would read every document ever sent.
 */
export function findFlowsWithSent(tx: AppDatabase, since: Date): Promise<FlowWithSent[]> {
  const isSentByFlow = and(
    eq(delivery.tenantId, flow.tenantId),
    eq(delivery.connectionId, flow.connectionId),
    eq(delivery.flowKey, flow.flowKey),
    eq(delivery.status, 'delivered'),
  );
  const last = tx
    .select({ connectionId: delivery.connectionId, sentAt: delivery.updatedAt })
    .from(delivery)
    .where(isSentByFlow)
    .orderBy(desc(delivery.updatedAt))
    .limit(1)
    .as('last');
  const recent = tx
    .select({ connectionId: delivery.connectionId, deliveries: count().as('deliveries') })
    .from(delivery)
    .where(and(isSentByFlow, gte(delivery.updatedAt, since)))
    .groupBy(delivery.connectionId)
    .as('recent');
  // The subqueries match the flow already. The joins need a condition all the same.
  return tx
    .select({
      connectionId: flow.connectionId,
      flowKey: flow.flowKey,
      state: flow.state,
      lastSentAt: last.sentAt,
      sentCount: recent.deliveries,
    })
    .from(flow)
    .leftJoinLateral(last, eq(last.connectionId, flow.connectionId))
    .leftJoinLateral(recent, eq(recent.connectionId, flow.connectionId));
}

/** How many deliveries of a flow are in the error queue. */
export type OpenErrors = Pick<DeliveryRow, 'connectionId' | 'flowKey'> & {
  readonly deliveries: number;
};

/** The open errors of each flow. A flow without any is left out. */
export function countOpenErrors(tx: AppDatabase): Promise<OpenErrors[]> {
  return tx
    .select({
      connectionId: delivery.connectionId,
      flowKey: delivery.flowKey,
      deliveries: count(),
    })
    .from(delivery)
    .where(inArray(delivery.status, [...errorQueueStatuses]))
    .groupBy(delivery.connectionId, delivery.flowKey);
}
