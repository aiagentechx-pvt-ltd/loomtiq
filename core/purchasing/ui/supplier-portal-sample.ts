import type { SupplierPortalHome, SupplierPortalOrderDetail } from '@loomtiq/contracts';
import { receivingSampleIds } from './purchasing-receiving-sample';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const supplierPortalSampleIds = {
  branch: receivingSampleIds.branch,
  /** The order whose lines the sample holds. */
  orderPartlyReceived: sampleId(2, 1),
  /** Submitted, no gate pass yet. */
  shipmentWithoutPass: sampleId(1, 1),
  /** Submitted, gate pass issued. */
  shipmentWithPass: sampleId(1, 2),
  /** Still a draft: no number yet. */
  shipmentDraft: sampleId(1, 3),
  /** Received without a pass on record. */
  shipmentReceived: sampleId(1, 4),
  /** Voided before any pass. */
  shipmentVoided: sampleId(1, 5),
} as const;

const supplier = { id: receivingSampleIds.supplier, code: 'SUP-0001', name: 'First Supplier' };

type Order = SupplierPortalHome['orders'][number];
type Shipment = SupplierPortalHome['shipments'][number];

const branchId = supplierPortalSampleIds.branch;

function sampleOrders(): Order[] {
  return [
    {
      purchaseOrder: { id: supplierPortalSampleIds.orderPartlyReceived, number: 'PO-00001' },
      branchId,
      orderDate: '2026-12-01',
      lineCount: 4,
      openLineCount: 2,
      nextExpectedDate: '2026-12-12',
    },
    {
      purchaseOrder: { id: sampleId(2, 2), number: 'PO-00002' },
      branchId,
      orderDate: '2026-12-03',
      lineCount: 2,
      openLineCount: 2,
      nextExpectedDate: '2026-12-15',
    },
  ];
}

/** Submitted shipments: one waiting for its gate pass, one with the pass issued. */
function submittedShipments(): Shipment[] {
  return [
    {
      expectedReceipt: {
        id: supplierPortalSampleIds.shipmentWithoutPass,
        number: 'ER-00001',
        status: 'submitted',
      },
      branchId,
      supplierDocumentRef: 'DOC-0001',
      expectedArrivalDate: '2026-12-11',
      purchaseOrderNumbers: ['PO-00001'],
      packageCount: 5,
      vehicleRef: 'VEH-0001',
      gatePass: null,
    },
    {
      expectedReceipt: {
        id: supplierPortalSampleIds.shipmentWithPass,
        number: 'ER-00002',
        status: 'submitted',
      },
      branchId,
      supplierDocumentRef: 'DOC-0002',
      expectedArrivalDate: '2026-12-10',
      purchaseOrderNumbers: ['PO-00001', 'PO-00002'],
      packageCount: 8,
      vehicleRef: 'VEH-0002',
      gatePass: {
        gatePassId: sampleId(3, 1),
        number: 'GP-00001',
        issuedAt: '2026-12-09T08:30:00.000Z',
      },
    },
  ];
}

/** Shipments that cannot take a gate pass: a draft, a received one without a pass and a voided one. */
function shipmentsWithoutPassAction(): Shipment[] {
  return [
    {
      expectedReceipt: { id: supplierPortalSampleIds.shipmentDraft, number: null, status: 'draft' },
      branchId,
      supplierDocumentRef: 'DOC-0003',
      expectedArrivalDate: '2026-12-14',
      purchaseOrderNumbers: ['PO-00002'],
      packageCount: 0,
      vehicleRef: null,
      gatePass: null,
    },
    {
      expectedReceipt: {
        id: supplierPortalSampleIds.shipmentReceived,
        number: 'ER-00003',
        status: 'received',
      },
      branchId,
      supplierDocumentRef: 'DOC-0004',
      expectedArrivalDate: '2026-12-08',
      purchaseOrderNumbers: ['PO-00001'],
      packageCount: 3,
      vehicleRef: null,
      gatePass: null,
    },
    {
      expectedReceipt: {
        id: supplierPortalSampleIds.shipmentVoided,
        number: 'ER-00004',
        status: 'voided',
      },
      branchId,
      supplierDocumentRef: 'DOC-0005',
      expectedArrivalDate: '2026-12-09',
      purchaseOrderNumbers: ['PO-00002'],
      packageCount: 2,
      vehicleRef: null,
      gatePass: null,
    },
  ];
}

function sampleShipments(): Shipment[] {
  return [...submittedShipments(), ...shipmentsWithoutPassAction()];
}

/** Two open orders and five shipments (submitted with and without a pass, draft, received, voided): the screen, memory-API and HTTP tests share it. */
export function sampleSupplierPortalHome(): SupplierPortalHome {
  return { supplier, orders: sampleOrders(), shipments: sampleShipments() };
}

/** The lines of the first sample order: not received, partly received, fully received and closed by the buyer. */
export function sampleSupplierPortalOrder(): SupplierPortalOrderDetail {
  const lines = [
    { ordered: '2800', received: '0', open: '2800', status: 'open' },
    { ordered: '1200.5', received: '400.25', open: '800.25', status: 'open' },
    { ordered: '600', received: '600', open: '0', status: 'open' },
    { ordered: '900', received: '850', open: '50', status: 'closed' },
  ] as const;
  return {
    purchaseOrder: { id: supplierPortalSampleIds.orderPartlyReceived, number: 'PO-00001' },
    branchId,
    orderDate: '2026-12-01',
    lines: lines.map(({ ordered, received, open, status }, index) => {
      const lineNumber = index + 1;
      return {
        lineId: sampleId(4, lineNumber),
        lineNumber,
        item: {
          id: sampleId(5, lineNumber),
          code: `ITEM-00${String(lineNumber)}`,
          name: `Sample item ${String(lineNumber)}`,
        },
        variant: null,
        orderedQuantity: { value: ordered, unit: 'MTR' },
        receivedQuantity: { value: received, unit: 'MTR' },
        openQuantity: { value: open, unit: 'MTR' },
        expectedDate: status === 'open' ? '2026-12-12' : null,
        status,
        unitPrice:
          lineNumber === 1 ? { amount: '12.500000', currency: 'EUR', unit: 'MTR' } : null,
      };
    }),
  };
}

export function emptySupplierPortalHome(): SupplierPortalHome {
  return { supplier, orders: [], shipments: [] };
}
