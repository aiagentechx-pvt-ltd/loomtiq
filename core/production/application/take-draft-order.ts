import { productionOrderErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { lockOrder, type OrderRow } from '../infra/order-repository';
import { ProductionRefusal, versionConflict } from './refusal';

/** The order named, held until commit: a draft of this branch, as the person read it. `field` is where the request names it. */
export async function takeDraftOrder(
  tx: AppDatabase,
  branchId: string,
  named: { readonly orderId: string; readonly expectedVersion: number; readonly field: string },
): Promise<OrderRow> {
  const { orderId, expectedVersion, field } = named;
  const order = await lockOrder(tx, { orderId, branchId });
  if (order === null) {
    throw new ProductionRefusal(productionOrderErrors.orderNotFound, field, orderId);
  }
  if (order.status !== 'draft') {
    throw new ProductionRefusal(productionOrderErrors.orderNotDraft, field, order.status);
  }
  if (order.version !== expectedVersion) {
    throw versionConflict({ ...order, updatedByName: order.updatedBy });
  }
  return order;
}
