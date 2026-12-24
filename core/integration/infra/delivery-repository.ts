import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { movementKey } from '../domain/intake-plan';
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

/** What an original and its reversal need to know of each other. */
export type DeliveryOfKey = Pick<DeliveryRow, keyof typeof ofKeyColumns>;
const ofKeyColumns = {
  id: delivery.id,
  sourceEventId: delivery.sourceEventId,
  sourceEventName: delivery.sourceEventName,
  sourceMovementId: delivery.sourceMovementId,
  flowKey: delivery.flowKey,
  status: delivery.status,
  sandbox: delivery.sandbox,
  externalSystem: delivery.externalSystem,
  externalDocumentNumber: delivery.externalDocumentNumber,
  externalYear: delivery.externalYear,
  externalLines: delivery.externalLines,
};

/** The deliveries that wait for one another under these keys: a movement's own, and its reversal's. */
export function findDeliveriesByOrderingKey(
  tx: AppDatabase,
  wanted: { readonly connectionId: string; readonly orderingKeys: readonly string[] },
): Promise<DeliveryOfKey[]> {
  return tx
    .select(ofKeyColumns)
    .from(delivery)
    .where(
      and(
        eq(delivery.connectionId, wanted.connectionId),
        inArray(delivery.orderingKey, [...wanted.orderingKeys]),
      ),
    );
}

/** Finds the delivery of a movement among these: `movementKey` of its event name and id. */
export const deliveriesByMovement = (
  deliveries: readonly DeliveryOfKey[],
): ReadonlyMap<string, DeliveryOfKey> =>
  new Map(deliveries.map((row) => [movementKey(row.sourceEventName, row.sourceMovementId), row]));

/** These deliveries of a connection, oldest first. */
export function findDeliveries(
  tx: AppDatabase,
  wanted: { readonly connectionId: string; readonly deliveryIds: readonly string[] },
): Promise<DeliveryRow[]> {
  return tx
    .select()
    .from(delivery)
    .where(
      and(
        eq(delivery.connectionId, wanted.connectionId),
        inArray(delivery.id, [...wanted.deliveryIds]),
      ),
    )
    .orderBy(asc(delivery.createdAt), asc(delivery.id));
}

/** Locks one delivery of a connection, so that its status changes once at a time. */
export async function lockDelivery(
  tx: AppDatabase,
  wanted: { readonly connectionId: string; readonly deliveryId: string },
): Promise<DeliveryRow | undefined> {
  const [locked] = await tx
    .select()
    .from(delivery)
    .where(and(eq(delivery.connectionId, wanted.connectionId), eq(delivery.id, wanted.deliveryId)))
    .for('update');
  return locked;
}

/** Locks these deliveries of any connection, in id order, so that two calls wait for each other and never deadlock. */
export function lockDeliveries(
  tx: AppDatabase,
  deliveryIds: readonly string[],
): Promise<DeliveryRow[]> {
  return tx
    .select()
    .from(delivery)
    .where(inArray(delivery.id, [...deliveryIds]))
    .orderBy(asc(delivery.id))
    .for('update');
}

/**
 * Changes locked deliveries in one statement. It is an upsert because each row gets its own values;
 * the rows are always there. Only the columns in `set` are written: add one here when a caller
 * starts to change it. The caller has raised the version of each row.
 */
export async function updateDeliveries(
  tx: AppDatabase,
  changed: readonly DeliveryRow[],
  stamp: WriteStamp,
): Promise<void> {
  if (changed.length === 0) {
    return;
  }
  await tx
    .insert(delivery)
    .values(changed.map((row) => ({ ...row, ...stampUpdate({ ...stamp, version: row.version }) })))
    .onConflictDoUpdate({
      target: delivery.id,
      set: {
        record: sql`excluded.record`,
        status: sql`excluded.status`,
        dataTries: sql`excluded.data_tries`,
        transientFailures: sql`excluded.transient_failures`,
        attemptCount: sql`excluded.attempt_count`,
        nextAttemptAt: sql`excluded.next_attempt_at`,
        leaseUntil: sql`excluded.lease_until`,
        sandbox: sql`excluded.sandbox`,
        unitMappingsVersion: sql`excluded.unit_mappings_version`,
        errorClass: sql`excluded.error_class`,
        errorMessage: sql`excluded.error_message`,
        externalSystem: sql`excluded.external_system`,
        externalDocumentNumber: sql`excluded.external_document_number`,
        externalYear: sql`excluded.external_year`,
        externalLines: sql`excluded.external_lines`,
        closedById: sql`excluded.closed_by_id`,
        closedByName: sql`excluded.closed_by_name`,
        closeReason: sql`excluded.close_reason`,
        version: sql`excluded.version`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
      },
    });
}
