import { purchaseOrderDetailSchema, type PurchaseOrderDetail } from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { findLinesOfOrder, findOrderHeader } from '../infra/read-queries';
import { notFound } from './errors';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type Progress = PurchaseOrderDetail['receiptProgress'];

interface LineQuantities {
  readonly received: string;
  readonly open: string;
}

function progressOf(lines: readonly LineQuantities[]): Progress {
  if (lines.every((line) => compareDecimal(line.received, '0') === 0)) {
    return 'not_received';
  }
  return lines.every((line) => compareDecimal(line.open, '0') === 0)
    ? 'fully_received'
    : 'partly_received';
}

/** Ordered minus received, never below zero. */
export function openOf(ordered: string, received: string): string {
  const open = subtractDecimal(ordered, received);
  return open.startsWith('-') ? '0' : open;
}

type StoredLine = Awaited<ReturnType<typeof findLinesOfOrder>>[number];

function noneReceived(line: StoredLine): LineQuantities {
  return { received: '0', open: line.orderedValue };
}

function lineView(line: StoredLine, item: ReturnType<typeof named>, quantities: LineQuantities) {
  const priced = line.unitPriceAmount && line.unitPriceCurrency;
  return {
    lineId: line.id,
    lineNumber: line.lineNumber,
    item,
    variant: null,
    orderedQuantity: quantityOf(line.orderedValue, line.orderedUnit),
    receivedQuantity: quantityOf(quantities.received, line.orderedUnit),
    openQuantity: quantityOf(quantities.open, line.orderedUnit),
    expectedDate: line.expectedDate,
    unitPrice: priced
      ? { amount: line.unitPriceAmount, currency: line.unitPriceCurrency, unit: line.orderedUnit }
      : null,
    status: line.status,
    note: line.note,
  };
}

export async function readPurchaseOrder(
  caller: PurchasingReadCaller,
  id: string,
): Promise<PurchaseOrderDetail> {
  return readInScope(caller, async (tx) => {
    const order = await findOrderHeader(tx, id);
    if (!order) {
      throw notFound('Purchase order', id);
    }
    const lines = await findLinesOfOrder(tx, id);
    const received = await sumReceivedByOrderLine(
      tx,
      lines.map((line) => line.id),
    );
    const items = await caller.ports.lookupItems(
      tx,
      lines.map((line) => line.itemId),
    );
    const suppliers = await caller.ports.lookupSuppliers(tx, [order.supplierId]);
    const quantities = lines.map((line) => {
      const got = received.get(line.id) ?? '0';
      return { received: got, open: openOf(line.orderedValue, got) };
    });
    return purchaseOrderDetailSchema.parse({
      id: order.id,
      number: order.number,
      revision: order.revision,
      version: order.version,
      supplier: named(suppliers, order.supplierId),
      orderDate: order.orderDate,
      status: order.status,
      receiptProgress: progressOf(quantities),
      lineCount: lines.length,
      branch: { id: order.branchId, code: order.branchId },
      currency: order.currency,
      note: order.note,
      source: order.sourceExternalId
        ? { systemKey: order.sourceSystemKey, externalId: order.sourceExternalId }
        : null,
      lines: lines.map((line, index) =>
        lineView(line, named(items, line.itemId), quantities[index] ?? noneReceived(line)),
      ),
      events: [],
    });
  });
}
