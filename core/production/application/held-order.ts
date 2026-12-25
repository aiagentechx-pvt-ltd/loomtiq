import { productionOrderErrors, productionOrderStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { lockOrder, requestIdOfOrder, type OrderRow } from '../infra/order-repository';
import type { HeldRequest, ProductionPorts } from './ports';
import { ProductionRefusal, requirePort, versionConflict } from './refusal';

/** Where a refusal points when the request names the order alone. */
export const ORDER_FIELD = 'orderId';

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

/**
 * The order named and its material request, both held until commit. The request is locked first: a
 * store that issues against it holds it while it tells this module, which then takes the order.
 * An order has one request, raised by its release. Call `assertRequestIsHeld` before any change.
 */
export async function holdOrderWithRequest(
  tx: AppDatabase,
  named: { readonly orderId: string; readonly branchId: string; readonly ports: ProductionPorts },
  field: string,
): Promise<{ order: OrderRow; request: HeldRequest | null }> {
  const requestId = await requestIdOfOrder(tx, named);
  const request =
    requestId === null
      ? null
      : await requirePort(named.ports.holdMaterialRequest, 'holdMaterialRequest')(tx, requestId);
  return { order: await holdOrder(tx, named, field), request };
}

/** Refuses an order that was released, and so got its request, between the two locks. */
export function assertRequestIsHeld(
  order: Pick<OrderRow, 'materialRequestId'>,
  request: Pick<HeldRequest, 'materialRequestId'> | null,
): void {
  if (order.materialRequestId !== (request?.materialRequestId ?? null)) {
    const code = WriteErrorCode.retryableConflict;
    throw new WriteError(code, writeErrorMessage(code));
  }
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
