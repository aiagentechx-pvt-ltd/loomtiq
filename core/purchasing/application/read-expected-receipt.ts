import { expectedReceiptDetailSchema, type ExpectedReceiptDetail } from '@loomtiq/contracts';
import { findOpenDraftId } from '../infra/goods-receipt-repository';
import { findExpectedHeader, findLinesOfExpected, findOrderLineHeads } from '../infra/read-queries';
import { notFound } from './errors';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

export async function readExpectedReceipt(
  caller: PurchasingReadCaller,
  id: string,
): Promise<ExpectedReceiptDetail> {
  return readInScope(caller, async (tx) => {
    const receipt = await findExpectedHeader(tx, id);
    if (!receipt) {
      throw notFound('Expected receipt', id);
    }
    const lines = await findLinesOfExpected(tx, id);
    const heads = await findOrderLineHeads(
      tx,
      lines.map((line) => line.purchaseOrderLineId),
    );
    const items = await caller.ports.lookupItems(
      tx,
      heads.map((head) => head.itemId),
    );
    const suppliers = await caller.ports.lookupSuppliers(tx, [receipt.supplierId]);
    return expectedReceiptDetailSchema.parse({
      id: receipt.id,
      number: receipt.number,
      version: receipt.version,
      status: receipt.status,
      submittedBy: receipt.submittedBy,
      supplier: named(suppliers, receipt.supplierId),
      expectedArrivalDate: receipt.expectedArrivalDate,
      supplierDocumentRef: receipt.supplierDocumentRef,
      vehicleRef: receipt.vehicleRef,
      replaces: null,
      openGoodsReceiptId: await findOpenDraftId(tx, id),
      lines: lines.map((line) => {
        const head = heads.find((entry) => entry.id === line.purchaseOrderLineId);
        if (!head) {
          throw new Error(`Order line ${line.purchaseOrderLineId} was not visible.`);
        }
        return {
          lineId: line.id,
          purchaseOrder: { id: head.orderId, number: head.orderNumber },
          purchaseOrderLineId: line.purchaseOrderLineId,
          item: named(items, head.itemId),
          variant: null,
          quantity: quantityOf(line.quantityValue, line.quantityUnit),
          supplierLotCode: line.supplierLotCode,
          units: [],
        };
      }),
    });
  });
}
