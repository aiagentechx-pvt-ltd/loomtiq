import { uuidv7 } from '@loomtiq/db';
import type { InspectionShift, Step } from './inspection-host-support';

const ORDERS_PATH = '/v1/purchasing/purchase-orders';

interface OrderRead {
  supplier: { id: string };
  lines: { lineId: string; item: { id: string; code: string } }[];
}

export function readOrder(
  step: Step,
  shift: InspectionShift,
  purchaseOrderId: string,
): Promise<OrderRead> {
  return step<OrderRead>(shift, {
    method: 'GET',
    path: `${ORDERS_PATH}/${purchaseOrderId}`,
    bearer: shift.owner,
  });
}

/** The first order of the demo seed: a supplier and items a new order may use. */
export function firstSeededOrder(step: Step, shift: InspectionShift): Promise<OrderRead> {
  const [purchaseOrderId] = shift.seeded.purchaseOrderIds;
  if (!purchaseOrderId) {
    throw new Error('The demo seeded no purchase order.');
  }
  return readOrder(step, shift, purchaseOrderId);
}

/** Saves and confirms an order with one line for each item id, all of the same quantity. */
export async function confirmedOrder(
  step: Step,
  shift: InspectionShift,
  order: {
    supplierId: string;
    itemIds: readonly string[];
    quantityPerLine: { value: string; unit: string };
  },
): Promise<OrderRead> {
  const { purchaseOrderId } = await step<{ purchaseOrderId: string }>(shift, {
    method: 'POST',
    path: ORDERS_PATH,
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      purchaseOrderId: null,
      expectedVersion: null,
      supplierId: order.supplierId,
      orderDate: shift.seeded.businessDate,
      note: null,
      lines: order.itemIds.map((itemId) => ({
        lineId: null,
        itemId,
        variantId: null,
        orderedQuantity: order.quantityPerLine,
        expectedDate: null,
        note: null,
      })),
    },
  });
  await step(shift, {
    method: 'POST',
    path: `${ORDERS_PATH}/${purchaseOrderId}/confirm`,
    bearer: shift.approver,
    body: { commandId: uuidv7(), purchaseOrderId, expectedVersion: 1 },
  });
  return readOrder(step, shift, purchaseOrderId);
}
