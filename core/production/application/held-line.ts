import { productionFloorErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import { exactBaseQuantity, judgePosting } from '../domain';
import { orderIdOfLine, readLine } from '../infra/dispensing-repository';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { holdOrder, statusOf } from './held-order';
import { ProductionRefusal, refuseField } from './refusal';

/** Where a refusal points when the request names a line. */
export const LINE_FIELD = 'orderLineId';
/** Where it names what is taken for the line, and how much. */
export const STOCK_FIELD = 'stockKeyId';
export const QUANTITY_FIELD = 'quantity';

/** The order to hold before the line is read. */
export async function requireOrderIdOfLine(
  tx: AppDatabase,
  named: { readonly orderLineId: string; readonly branchId: string },
): Promise<string> {
  const orderId = await orderIdOfLine(tx, named);
  if (orderId === null) {
    throw new ProductionRefusal(productionFloorErrors.lineNotFound, LINE_FIELD, named.orderLineId);
  }
  return orderId;
}

/** The status an order has after a dispensing. Refused when it takes none; `field` is where the request names the order. */
export function requireTakesDispensing(order: OrderRow, field: string) {
  const posting = judgePosting(statusOf(order), 'dispensing');
  if (posting.kind === 'refused') {
    throw new ProductionRefusal(posting.refusal, field, posting.detail);
  }
  return posting.statusAfter;
}

/**
 * A line that still takes a dispensing, and the status its order has after the first one. The caller
 * holds the order, so nobody finishes the line or adds to its total meanwhile.
 */
export async function openLineOf(tx: AppDatabase, order: OrderRow, orderLineId: string) {
  const statusAfter = requireTakesDispensing(order, LINE_FIELD);
  const line = await readLine(tx, orderLineId);
  if (line === null) {
    throw new Error(`Order line ${orderLineId} is gone, but lines are never deleted.`);
  }
  if (line.finishedAt !== null) {
    const { lineFinished } = productionFloorErrors;
    throw new ProductionRefusal(lineFinished, LINE_FIELD, `line ${line.lineNumber}`);
  }
  return { line, statusAfter };
}

/**
 * The open line of a command that moves no stock: it holds the order alone. A command that posts stock
 * calls `holdOrderWithRequest` first, or it could wait for a store's issue that waits for it.
 */
export async function holdOpenLine(
  tx: AppDatabase,
  { orderLineId, branchId }: { readonly orderLineId: string; readonly branchId: string },
): Promise<{ readonly order: OrderRow; readonly line: OrderLineRow }> {
  const orderId = await requireOrderIdOfLine(tx, { orderLineId, branchId });
  const order = await holdOrder(tx, { orderId, branchId }, LINE_FIELD);
  const { line } = await openLineOf(tx, order, orderLineId);
  return { order, line };
}

/** A quantity a person typed, in the base unit of the line. `field` is where the request has it. */
export function baseQuantityFor(entered: Quantity, line: OrderLineRow, field: string): Quantity {
  const quantity = exactBaseQuantity(entered, line.baseUnit);
  if (quantity === null) {
    refuseField(
      field,
      `${entered.value} ${entered.unit} does not come out exactly in ${line.baseUnit}, or is too large. Enter it in ${line.baseUnit}.`,
    );
  }
  return quantity;
}
