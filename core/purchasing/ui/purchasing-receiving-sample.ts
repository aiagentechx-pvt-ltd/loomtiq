import type { ExpectedReceiptDetail, PurchaseOrderDetail } from '@loomtiq/contracts';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const receivingSampleIds = {
  expectedReceipt: sampleId(1, 1),
  purchaseOrder: sampleId(2, 1),
  purchaseOrderLine: sampleId(3, 1),
  item: sampleId(4, 1),
  supplier: sampleId(5, 1),
  location: sampleId(6, 1),
  otherLocation: sampleId(6, 2),
  declaredUnit: sampleId(7, 1),
  branch: sampleId(8, 1),
  counter: sampleId(9, 1),
  approver: sampleId(9, 2),
} as const;

export const receivingSamplePeople = {
  counter: { id: receivingSampleIds.counter, name: 'Counter One' },
  approver: { id: receivingSampleIds.approver, name: 'Approver Two' },
} as const;

export const receivingSampleLocations = [
  { id: receivingSampleIds.location, code: 'DOCK-01' },
  { id: receivingSampleIds.otherLocation, code: 'DOCK-02' },
] as const;

export const receivingSampleReasons = [
  { code: 'short_delivery', label: 'Short delivery' },
  { code: 'damage_in_transit', label: 'Damage in transit' },
  { code: 'wrong_item', label: 'Wrong item' },
] as const;

const supplier = {
  id: receivingSampleIds.supplier,
  code: 'SUP-001',
  name: 'First Supplier',
};
const item = { id: receivingSampleIds.item, code: 'ITEM-001', name: 'Sample item' };
const openQuantity = { value: '100.000', unit: 'PCS' };

export interface PurchasingReceivingSample {
  expectedReceipt: ExpectedReceiptDetail;
  purchaseOrder: PurchaseOrderDetail;
}

function samplePurchaseOrder(): PurchaseOrderDetail {
  return {
    id: receivingSampleIds.purchaseOrder,
    number: 'PO-0001',
    revision: 1,
    version: 1,
    supplier,
    orderDate: '2026-11-01',
    status: 'confirmed',
    receiptProgress: 'not_received',
    lineCount: 1,
    branch: { id: receivingSampleIds.branch, code: 'BR-01' },
    currency: null,
    note: null,
    source: null,
    lines: [
      {
        lineId: receivingSampleIds.purchaseOrderLine,
        lineNumber: 1,
        item,
        variant: null,
        orderedQuantity: openQuantity,
        receivedQuantity: { value: '0', unit: 'PCS' },
        openQuantity,
        expectedDate: '2026-12-01',
        unitPrice: null,
        status: 'open',
        note: null,
      },
    ],
    events: [],
  };
}

function sampleExpectedReceipt(purchaseOrder: PurchaseOrderDetail): ExpectedReceiptDetail {
  return {
    id: receivingSampleIds.expectedReceipt,
    number: 'ER-0001',
    version: 1,
    status: 'submitted',
    submittedBy: 'supplier',
    supplier,
    expectedArrivalDate: '2026-12-01',
    supplierDocumentRef: 'DOC-0001',
    vehicleRef: 'VEH-0001',
    replaces: null,
    openGoodsReceiptId: null,
    lines: [
      {
        lineId: sampleId(1, 11),
        purchaseOrder: { id: purchaseOrder.id, number: purchaseOrder.number },
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        item,
        variant: null,
        quantity: openQuantity,
        supplierLotCode: 'LOT-SUP-1',
        units: [
          {
            unitId: receivingSampleIds.declaredUnit,
            typeKey: 'carton',
            label: 'Carton 1',
            lotCode: null,
            quantity: openQuantity,
            netWeight: null,
            grossWeight: null,
            attributes: [],
          },
        ],
      },
    ],
  };
}

/** One submitted expected receipt and its open purchase order for receiving tests. */
export function createPurchasingReceivingSample(): PurchasingReceivingSample {
  const purchaseOrder = samplePurchaseOrder();
  return {
    purchaseOrder,
    expectedReceipt: sampleExpectedReceipt(purchaseOrder),
  };
}

export const purchasingReceivingSample = createPurchasingReceivingSample();
