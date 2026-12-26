import type { AppDatabase } from '@loomtiq/db';
import type { goodsReceipt } from '../../infra/schema';
import {
  insertDiscrepancy,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  type Writer,
} from './purchasing-fixtures';

export interface DeliveryLine {
  orderLineId: string;
  expectedLineId: string;
}

export interface Delivery {
  id: string;
  branchId: string;
  supplierId: string;
  lines: DeliveryLine[];
}

/** A submitted expected receipt with one line per declared quantity, each against its own order line. */
export async function insertDelivery(
  tx: AppDatabase,
  writer: Writer,
  delivery: { supplierId: string; declared: readonly string[] },
): Promise<Delivery> {
  const { supplierId, declared } = delivery;
  const id = await insertExpectedReceipt(tx, writer, { supplierId });
  const purchaseOrderId = await insertOrder(tx, writer, { supplierId });
  const lines: DeliveryLine[] = [];
  for (const [index, quantityValue] of declared.entries()) {
    const orderLineId = await insertOrderLine(tx, writer, {
      purchaseOrderId,
      lineNumber: index + 1,
      orderedValue: quantityValue,
    });
    const expectedLineId = await insertExpectedLine(tx, writer, {
      expectedReceiptId: id,
      purchaseOrderLineId: orderLineId,
      quantityValue,
    });
    lines.push({ orderLineId, expectedLineId });
  }
  return { id, branchId: writer.branchId, supplierId, lines };
}

export interface PartLine {
  line: DeliveryLine | undefined;
  counted: string;
  /** A short of this quantity that is kept open. */
  keptOpen?: string;
  /** A short of this quantity that is claimed. */
  claimed?: string;
}

export type NewPart = Partial<typeof goodsReceipt.$inferInsert> & {
  delivery: Delivery;
  lines: readonly PartLine[];
};

/** A goods receipt of the delivery, confirmed unless the overrides say otherwise, written straight to its tables. */
export async function insertPart(tx: AppDatabase, writer: Writer, part: NewPart): Promise<string> {
  const { delivery, lines, ...overrides } = part;
  const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
    supplierId: delivery.supplierId,
    expectedReceiptId: delivery.id,
    status: 'confirmed',
    confirmedAt: new Date('2026-12-02T10:00:00.000Z'),
    confirmedOn: '2026-12-02',
    ...overrides,
  });
  for (const [index, { line, counted, keptOpen, claimed }] of lines.entries()) {
    if (!line) {
      throw new Error(`Line ${index + 1} of the part names no line of the delivery.`);
    }
    const goodsReceiptLineId = await insertGoodsReceiptLine(tx, writer, {
      goodsReceiptId,
      purchaseOrderLineId: line.orderLineId,
      lineNumber: index + 1,
      countedValue: counted,
      acceptedValue: counted,
    });
    if (keptOpen !== undefined) {
      await insertDiscrepancy(tx, writer, {
        goodsReceiptLineId,
        quantityValue: keptOpen,
        disposition: 'keep_open',
      });
    }
    if (claimed !== undefined) {
      await insertDiscrepancy(tx, writer, {
        goodsReceiptLineId,
        quantityValue: claimed,
        disposition: 'claim',
      });
    }
  }
  return goodsReceiptId;
}
