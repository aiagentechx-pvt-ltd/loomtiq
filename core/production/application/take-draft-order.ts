import { productionOrderErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { lockOrder, type OrderRow } from '../infra/order-repository';
import { ProductionRefusal, versionConflict } from './refusal';

const ORDER_FIELD = 'draft.orderId';

/** The order named, held until commit: a draft of this branch, as the person read it. */
export async function takeDraftOrder(
  tx: AppDatabase,
  branchId: string,
  named: { readonly orderId: string; readonly expectedVersion: number },
): Promise<OrderRow> {
  const { orderId, expectedVersion } = named;
  const order = await lockOrder(tx, { orderId, branchId });
  if (order === null) {
    throw new ProductionRefusal(productionOrderErrors.orderNotFound, ORDER_FIELD, orderId);
  }
  if (order.status !== 'draft') {
    throw new ProductionRefusal(productionOrderErrors.orderNotDraft, ORDER_FIELD, order.status);
  }
  if (order.version !== expectedVersion) {
    // The order stores no name, so the refusal has the id of who changed it.
    throw versionConflict({ ...order, updatedByName: order.updatedBy });
  }
  return order;
}
