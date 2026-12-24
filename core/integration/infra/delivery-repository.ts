import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { delivery } from './delivery-schema';

export type DeliveryRow = typeof delivery.$inferSelect;

/** What intake knows of a delivery when it makes one. */
export type NewDelivery = Pick<
  DeliveryRow,
  | 'flowKey'
  | 'sourceEventId'
  | 'sourceEventName'
  | 'sourceMovementId'
  | 'orderingKey'
  | 'documentCode'
  | 'businessDate'
  | 'record'
  | 'status'
  | 'dataTries'
  | 'errorClass'
  | 'errorMessage'
>;

/**
 * Writes the deliveries, and leaves out one whose event has a delivery on its flow already. Their
 * ids rise in the order given, because deliveries made at one instant are sent in the order of ids.
 */
export async function insertDeliveries(
  tx: AppDatabase,
  created: {
    readonly connection: { readonly id: string; readonly branchId: string };
    readonly deliveries: readonly NewDelivery[];
    readonly stamp: WriteStamp;
  },
): Promise<Pick<DeliveryRow, 'id' | 'branchId' | 'sourceEventId' | 'flowKey' | 'status'>[]> {
  if (created.deliveries.length === 0) {
    return [];
  }
  return tx
    .insert(delivery)
    .values(
      created.deliveries.map((values) => ({
        ...stampInsert(created.stamp),
        ...values,
        id: uuidv7(),
        branchId: created.connection.branchId,
        connectionId: created.connection.id,
      })),
    )
    .onConflictDoNothing({
      target: [delivery.tenantId, delivery.connectionId, delivery.flowKey, delivery.sourceEventId],
    })
    .returning({
      id: delivery.id,
      branchId: delivery.branchId,
      sourceEventId: delivery.sourceEventId,
      flowKey: delivery.flowKey,
      status: delivery.status,
    });
}

/** The deliveries that wait for one another under these keys: a movement's own, and its reversal's. */
export function findDeliveriesByOrderingKey(
  tx: AppDatabase,
  wanted: { readonly connectionId: string; readonly orderingKeys: readonly string[] },
) {
  return tx
    .select({
      sourceEventId: delivery.sourceEventId,
      sourceEventName: delivery.sourceEventName,
      sourceMovementId: delivery.sourceMovementId,
      flowKey: delivery.flowKey,
    })
    .from(delivery)
    .where(
      and(
        eq(delivery.connectionId, wanted.connectionId),
        inArray(delivery.orderingKey, [...wanted.orderingKeys]),
      ),
    );
}
