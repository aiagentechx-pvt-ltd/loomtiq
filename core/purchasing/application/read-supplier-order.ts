import { z } from 'zod';
import {
  supplierPortalOrderDetailSchema,
  type SupplierPortalOrderDetail,
} from '@loomtiq/contracts';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { findLinesOfOrder } from '../infra/read-queries';
import { findConfirmedOrderOf } from '../infra/supplier-portal-queries';
import { notFound } from './errors';
import { openOf } from './read-purchase-order';
import {
  named,
  quantityOf,
  readInScope,
  supplierOf,
  type PurchasingReadCaller,
} from './read-support';

/** The id comes from the address: one that is not a UUID would fail in the database as a server error. */
const orderIdSchema = z.uuid();

type StoredLine = Awaited<ReturnType<typeof findLinesOfOrder>>[number];

/** The stored price of a line, or null when the amount or the currency is missing. */
function unitPriceOf(line: StoredLine) {
  if (!line.unitPriceAmount || !line.unitPriceCurrency) {
    return null;
  }
  return {
    amount: line.unitPriceAmount,
    currency: line.unitPriceCurrency,
    unit: line.orderedUnit,
  };
}

/**
 * One confirmed order of the signed-in supplier with the quantities and the stored price of its
 * lines. Any other order, such as a draft or another supplier's, is not found: the answer never
 * says that it exists.
 */
export async function readSupplierOrder(
  caller: PurchasingReadCaller,
  purchaseOrderId: string,
): Promise<SupplierPortalOrderDetail> {
  const supplierId = supplierOf(caller);
  if (!orderIdSchema.safeParse(purchaseOrderId).success) {
    throw notFound('Purchase order', purchaseOrderId);
  }
  return readInScope(caller, async (tx) => {
    const order = await findConfirmedOrderOf(tx, supplierId, purchaseOrderId);
    if (!order) {
      throw notFound('Purchase order', purchaseOrderId);
    }
    const lines = await findLinesOfOrder(tx, order.id);
    const received = await sumReceivedByOrderLine(
      tx,
      lines.map((line) => line.id),
    );
    const items = await caller.ports.lookupItems(
      tx,
      lines.map((line) => line.itemId),
    );
    return supplierPortalOrderDetailSchema.parse({
      purchaseOrder: { id: order.id, number: order.number },
      branchId: order.branchId,
      orderDate: order.orderDate,
      lines: lines.map((line) => {
        const receivedValue = received.get(line.id) ?? '0';
        return {
          lineId: line.id,
          lineNumber: line.lineNumber,
          item: named(items, line.itemId),
          variant: null,
          orderedQuantity: quantityOf(line.orderedValue, line.orderedUnit),
          receivedQuantity: quantityOf(receivedValue, line.orderedUnit),
          openQuantity: quantityOf(openOf(line.orderedValue, receivedValue), line.orderedUnit),
          expectedDate: line.expectedDate,
          unitPrice: unitPriceOf(line),
          status: line.status,
        };
      }),
    });
  });
}
