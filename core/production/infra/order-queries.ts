import { and, asc, desc, eq, gte, lt, lte } from 'drizzle-orm';
import type { ProductionOrderListQuery } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { OrderRow } from './order-repository';
import { productionOrder, productionOrderStatusEvent } from './order-schema';

export type StatusEventRow = typeof productionOrderStatusEvent.$inferSelect;

/** The newest orders of the branch first: ids are in the order of time. `olderThan` is where the last page ended. */
export function pageOrders(
  tx: AppDatabase,
  ask: Pick<ProductionOrderListQuery, 'number' | 'status' | 'neededFrom' | 'neededTo'> & {
    readonly branchId: string;
    readonly olderThan: string | undefined;
    readonly limit: number;
  },
): Promise<OrderRow[]> {
  const { branchId, number, status, neededFrom, neededTo, olderThan, limit } = ask;
  return tx
    .select()
    .from(productionOrder)
    .where(
      and(
        eq(productionOrder.branchId, branchId),
        number === undefined ? undefined : eq(productionOrder.number, number),
        status === undefined ? undefined : eq(productionOrder.status, status),
        neededFrom === undefined ? undefined : gte(productionOrder.neededBy, neededFrom),
        neededTo === undefined ? undefined : lte(productionOrder.neededBy, neededTo),
        olderThan === undefined ? undefined : lt(productionOrder.id, olderThan),
      ),
    )
    .orderBy(desc(productionOrder.id))
    .limit(limit);
}

/** An order to read. Every command holds the order while it writes, so nothing changes until the read ends. */
export async function holdOrderToRead(
  tx: AppDatabase,
  { orderId, branchId }: { readonly orderId: string; readonly branchId: string },
): Promise<OrderRow | null> {
  const [found] = await tx
    .select()
    .from(productionOrder)
    .where(and(eq(productionOrder.id, orderId), eq(productionOrder.branchId, branchId)))
    .for('share');
  return found ?? null;
}

/** Every change of the order's status and every reversed posting, the oldest first. */
export function statusEventsOf(tx: AppDatabase, orderId: string): Promise<StatusEventRow[]> {
  return tx
    .select()
    .from(productionOrderStatusEvent)
    .where(eq(productionOrderStatusEvent.orderId, orderId))
    .orderBy(asc(productionOrderStatusEvent.id));
}
