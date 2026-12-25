import { productionOrderErrors, productionOrderStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { lockOrder, type OrderRow } from '../infra/order-repository';
import { ProductionRefusal, versionConflict } from './refusal';

/** The order named, held until commit. `field` is where the request names it. */
export async function holdOrder(
  tx: AppDatabase,
  named: { readonly orderId: string; readonly branchId: string },
  field: string,
): Promise<OrderRow> {
  const order = await lockOrder(tx, named);
  if (order === null) {
    throw new ProductionRefusal(productionOrderErrors.orderNotFound, field, named.orderId);
  }
  return order;
}

/** Refuses an order that changed since the person read it. Check its status first: that says more. */
export function assertAsRead(order: OrderRow, expectedVersion: number): void {
  if (order.version !== expectedVersion) {
    // The order stores no name, so the refusal has the id of who changed it.
    throw versionConflict({ ...order, updatedByName: order.updatedBy });
  }
}

export function statusOf(order: OrderRow): (typeof productionOrderStatuses)[number] {
  const status = productionOrderStatuses.find((known) => known === order.status);
  if (status === undefined) {
    throw new Error(`Order ${order.id} has the unknown status ${order.status}.`);
  }
  return status;
}
