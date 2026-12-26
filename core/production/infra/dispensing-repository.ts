import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { productionOrderDeviation, productionOrderDispensing } from './floor-schema';
import type { OrderLineRow, OrderRow } from './order-repository';
import { productionOrderLine } from './order-schema';

export type DispensingRow = typeof productionOrderDispensing.$inferSelect;
export type DeviationRow = typeof productionOrderDeviation.$inferSelect;

/** The order a line is on, read without a lock. Null for a line of another branch. */
export async function orderIdOfLine(
  tx: AppDatabase,
  { orderLineId, branchId }: { orderLineId: string; branchId: string },
): Promise<string | null> {
  const [found] = await tx
    .select({ orderId: productionOrderLine.orderId })
    .from(productionOrderLine)
    .where(
      and(eq(productionOrderLine.id, orderLineId), eq(productionOrderLine.branchId, branchId)),
    );
  return found?.orderId ?? null;
}

/** A line as it is now. The caller holds its order, so nobody changes the line or adds to it meanwhile. */
export async function readLine(tx: AppDatabase, orderLineId: string): Promise<OrderLineRow | null> {
  const [found] = await tx
    .select()
    .from(productionOrderLine)
    .where(eq(productionOrderLine.id, orderLineId));
  return found ?? null;
}

/** Every dispensing against these lines and every reversal of one, oldest first. */
export function dispensingsOfLines(
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<DispensingRow[]> {
  return tx
    .select()
    .from(productionOrderDispensing)
    .where(inArray(productionOrderDispensing.orderLineId, [...orderLineIds]))
    .orderBy(asc(productionOrderDispensing.id));
}

/** Every limit accepted for these lines, newest first. The first of a line and side is in force. */
export function deviationsOfLines(
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<DeviationRow[]> {
  return tx
    .select()
    .from(productionOrderDeviation)
    .where(inArray(productionOrderDeviation.orderLineId, [...orderLineIds]))
    .orderBy(desc(productionOrderDeviation.deviationNumber));
}

type LineOfDispensing = Pick<OrderLineRow, 'id' | 'orderId' | 'branchId'>;

/** What was taken for a line, with the movement that consumed it. */
type NewDispensing = Pick<
  DispensingRow,
  'stockKeyId' | 'lotId' | 'quantityValue' | 'quantityUnit' | 'movementId' | 'createdByName'
> & {
  readonly line: LineOfDispensing;
  /** The dispensing that this one undoes. */
  readonly reversesId?: string;
};

/** Stores what one movement consumed for the lines of an order. The rows never change. */
export async function insertDispensings(
  tx: AppDatabase,
  stamp: WriteStamp,
  dispensings: readonly NewDispensing[],
): Promise<DispensingRow[]> {
  if (dispensings.length === 0) {
    return [];
  }
  const stamped = stampInsert({ ...stamp, version: 1 });
  const rows = dispensings.map(({ line, ...dispensing }) => {
    const { id: orderLineId, orderId, branchId } = line;
    return { ...stamped, ...dispensing, id: uuidv7(), branchId, orderId, orderLineId };
  });
  return tx.insert(productionOrderDispensing).values(rows).returning();
}

/** What one movement of an order consumed for its lines. */
export function dispensingsOfMovement(
  tx: AppDatabase,
  { id: orderId, branchId }: Pick<OrderRow, 'id' | 'branchId'>,
  movementId: string,
): Promise<DispensingRow[]> {
  return tx
    .select()
    .from(productionOrderDispensing)
    .where(
      and(
        eq(productionOrderDispensing.branchId, branchId),
        eq(productionOrderDispensing.orderId, orderId),
        eq(productionOrderDispensing.movementId, movementId),
      ),
    )
    .orderBy(asc(productionOrderDispensing.id));
}

type NewDeviation = Pick<
  DeviationRow,
  'side' | 'limitValue' | 'limitUnit' | 'reason' | 'createdByName'
> & { readonly stamp: WriteStamp };

/**
 * A limit that a person accepted for a line, with the next number of its side. The row never changes:
 * a later one takes its place. The caller holds the order, so no two limits get one number.
 */
export async function insertDeviation(
  tx: AppDatabase,
  { id: orderLineId, orderId, branchId }: Pick<OrderLineRow, 'id' | 'orderId' | 'branchId'>,
  { stamp, ...deviation }: NewDeviation,
): Promise<DeviationRow> {
  const accepted = await deviationsOfLines(tx, [orderLineId]);
  const newest = accepted.find(({ side }) => side === deviation.side);
  const deviationNumber = (newest?.deviationNumber ?? 0) + 1;
  const row = { ...deviation, deviationNumber, id: uuidv7(), branchId, orderId, orderLineId };
  const [inserted] = await tx
    .insert(productionOrderDeviation)
    .values({ ...stampInsert({ ...stamp, version: 1 }), ...row })
    .returning();
  if (inserted === undefined) {
    throw new Error(`The new limit for line ${orderLineId} was not stored.`);
  }
  return inserted;
}
