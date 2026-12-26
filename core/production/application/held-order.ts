import { productionOrderErrors, productionOrderStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { PostedMovement } from '../domain';
import { lockOrder, requestIdOfOrder, type OrderRow } from '../infra/order-repository';
import type { HeldRequest, ProductionPorts } from './ports';
import { changedMeanwhile, ProductionRefusal, requirePort, versionConflict } from './refusal';

/**
 * How inventory names an order on its documents (ADR-0039 D1). A copy of its
 * `PRODUCTION_ORDER_DOCUMENT_TYPE`, because this module reaches inventory only through the host.
 */
export const ORDER_DOCUMENT_TYPE = 'production_order';

/** How inventory names a material request on its documents. A copy for the same reason. */
const REQUEST_DOCUMENT_TYPE = 'material_request';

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

/** An order names a request of its own branch that exists. Anything else is a fault, not a refusal. */
async function holdRequest(
  tx: AppDatabase,
  { branchId, ports }: { readonly branchId: string; readonly ports: ProductionPorts },
  materialRequestId: string,
): Promise<HeldRequest> {
  const hold = requirePort(ports.holdMaterialRequest, 'holdMaterialRequest');
  const request = await hold(tx, { materialRequestId, branchId });
  if (request === null) {
    throw new Error(`Branch ${branchId} has no material request ${materialRequestId}.`);
  }
  return request;
}

/**
 * The order named and its material request, both held until commit. The request is locked first: a
 * store that issues against it holds it while it tells this module, which then takes the order.
 * An order has one request, raised by its release. When that happened between the two locks, the
 * person is asked to try again.
 */
export async function holdOrderWithRequest(
  tx: AppDatabase,
  named: { readonly orderId: string; readonly branchId: string; readonly ports: ProductionPorts },
  field: string,
): Promise<{ order: OrderRow; request: HeldRequest | null }> {
  const requestId = await requestIdOfOrder(tx, named);
  const request = requestId === null ? null : await holdRequest(tx, named, requestId);
  const order = await holdOrder(tx, named, field);
  if (order.materialRequestId !== requestId) {
    throw changedMeanwhile();
  }
  return { order, request };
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

/** How the movements of an order name it. */
export function documentOf({ id, number }: Pick<OrderRow, 'id' | 'number'>) {
  if (number === null) {
    throw new Error(`Order ${id} was released without a number.`);
  }
  return { type: ORDER_DOCUMENT_TYPE, id, code: number };
}

/** Every movement posted for the order, reversals too. The caller holds the order, so none is added meanwhile. */
export function movementsOfOrder(
  tx: AppDatabase,
  ports: ProductionPorts,
  { id }: Pick<OrderRow, 'id'>,
): Promise<readonly PostedMovement[]> {
  const read = requirePort(ports.readDocumentMovements, 'readDocumentMovements');
  return read(tx, { type: ORDER_DOCUMENT_TYPE, id });
}

/** The movements of the order and those of its material request, which brought its stock. */
export async function movementsOfOrderAndRequest(
  tx: AppDatabase,
  ports: ProductionPorts,
  order: OrderRow,
): Promise<PostedMovement[]> {
  const { materialRequestId } = order;
  const read = requirePort(ports.readDocumentMovements, 'readDocumentMovements');
  const ofOrder = await movementsOfOrder(tx, ports, order);
  const ofRequest =
    materialRequestId === null
      ? []
      : await read(tx, { type: REQUEST_DOCUMENT_TYPE, id: materialRequestId });
  return [...ofOrder, ...ofRequest];
}
