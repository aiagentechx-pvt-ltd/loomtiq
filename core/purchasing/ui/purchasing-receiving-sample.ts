import type {
  ExpectedReceiptDetail,
  PackageIssueReasons,
  PackageWeightReasons,
  PurchaseOrderDetail,
  ReceivedPackages,
  RestClosureReasons,
  WaitingCharge,
  WaitingStatus,
} from '@loomtiq/contracts';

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
  gateVisit: sampleId(10, 1),
  waitingCharge: sampleId(11, 1),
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
  /** Fixed example figures. The server's tests prove the rule, so these are not worked out. */
  waitingStatus: WaitingStatus | null;
  /** What confirming a receipt records. Null is a visit with no charge. */
  waitingCharge: WaitingCharge | null;
  /** The draft's packages: within, under with a reason, over without, not weighed, no declared weight. */
  receivedPackages: ReceivedPackages['rows'];
  packageWeightReasons: PackageWeightReasons['rows'];
  /** Empty is an edition that flags no packages. */
  packageIssueReasons: PackageIssueReasons['rows'];
  /** Empty is an edition that closes no rests. */
  restClosureReasons: RestClosureReasons['rows'];
}

const bdt = (amount: string) => ({ amount, currency: 'BDT' });

function sampleWaitingStatus(): WaitingStatus {
  return {
    expectedReceiptId: receivingSampleIds.expectedReceipt,
    gateVisitId: receivingSampleIds.gateVisit,
    gateInAt: '2026-12-01T07:00:00.000Z',
    gateOutAt: null,
    asOf: '2026-12-01T08:00:00.000Z',
    phase: 'waiting',
    terms: { freeMinutes: 5, ratePerHour: bdt('600.00') },
    waitingSeconds: 3600,
    chargeableMinutes: 55,
    amount: bdt('550.00'),
    heldStop: null,
  };
}

function sampleWaitingCharge(): WaitingCharge {
  return {
    id: receivingSampleIds.waitingCharge,
    gateVisitId: receivingSampleIds.gateVisit,
    gateInAt: '2026-12-01T07:00:00.000Z',
    unloadingStartedAt: '2026-12-01T08:00:00.000Z',
    waitingSeconds: 3600,
    freeMinutes: 5,
    chargeableMinutes: 55,
    ratePerHour: bdt('600.00'),
    amount: bdt('550.00'),
  };
}

const moistureReason = { code: 'moisture', label: 'Moisture' };

const sampleWeightReasons = [
  moistureReason,
  { code: 'packing_differs', label: 'Packing material differs' },
] as const;

const sampleIssueReasons = [
  { code: 'torn', label: 'Torn' },
  { code: 'wet', label: 'Wet' },
] as const;

const sampleRestClosureReasons = [
  { code: 'supplier_will_not_deliver', label: 'The supplier will not deliver the rest' },
  { code: 'no_longer_needed', label: 'No longer needed' },
] as const;

type SampleWeighing = NonNullable<ReceivedPackages['rows'][number]['weighing']>;

function sampleWeighing(
  index: number,
  figures: Pick<SampleWeighing, 'result' | 'difference' | 'differencePercent' | 'reason'> & {
    measured: string;
  },
): SampleWeighing {
  const { measured, ...result } = figures;
  return {
    weighingId: sampleId(13, index),
    grossWeight: { value: measured, unit: 'KGM' },
    ...result,
    tolerance: { overPercent: '2.0', underPercent: '2.0' },
    weighedAt: '2026-12-01T08:30:00.000Z',
    weighedBy: receivingSamplePeople.counter,
  };
}

function sampleReceivedPackages(): ReceivedPackages['rows'] {
  const kilos = (value: string) => ({ value, unit: 'KGM' });
  const base = (index: number, declared: string | null) => ({
    packageId: sampleId(12, index),
    packageCode: `PKG-${String(index).padStart(6, '0')}`,
    label: `SUP-PKG-${String(index).padStart(3, '0')}`,
    typeKey: 'carton',
    lotCode: 'LOT-SUP-1',
    purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
    keptInUnits: true,
    quantity: { value: '20', unit: 'PCS' },
    declaredGrossWeight: declared === null ? null : kilos(declared),
  });
  return [
    {
      ...base(1, '30.0'),
      weighing: sampleWeighing(1, {
        measured: '30.2',
        result: 'within',
        difference: kilos('0.2'),
        differencePercent: '0.7',
        reason: null,
      }),
    },
    {
      ...base(2, '31.0'),
      weighing: sampleWeighing(2, {
        measured: '30.2',
        result: 'under',
        difference: kilos('-0.8'),
        differencePercent: '-2.6',
        reason: moistureReason,
      }),
    },
    {
      ...base(3, '30.0'),
      weighing: sampleWeighing(3, {
        measured: '31.5',
        result: 'over',
        difference: kilos('1.5'),
        differencePercent: '5.0',
        reason: null,
      }),
    },
    { ...base(4, '30.0'), weighing: null },
    { ...base(5, null), weighing: null },
  ];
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
    vehicleOnSite: false,
    gatePassIssued: false,
    lines: [
      {
        lineId: sampleId(1, 11),
        purchaseOrder: { id: purchaseOrder.id, number: purchaseOrder.number },
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        item,
        variant: null,
        quantity: openQuantity,
        supplierLotCode: 'LOT-SUP-1',
        trackedByLot: false,
        progress: null,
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
    waitingStatus: sampleWaitingStatus(),
    waitingCharge: sampleWaitingCharge(),
    receivedPackages: sampleReceivedPackages(),
    packageWeightReasons: [...sampleWeightReasons],
    packageIssueReasons: [...sampleIssueReasons],
    restClosureReasons: [...sampleRestClosureReasons],
  };
}

/** The same delivery after a first part: 82 of the 86 declared arrived and 4 are still expected. */
export function createPartReceivedSample(): PurchasingReceivingSample {
  const sample = createPurchasingReceivingSample();
  const pieces = (value: string) => ({ value, unit: openQuantity.unit });
  for (const line of sample.expectedReceipt.lines) {
    line.quantity = pieces('86');
    line.progress = { declared: pieces('86'), stillExpected: pieces('4') };
  }
  for (const line of sample.purchaseOrder.lines) {
    line.receivedQuantity = pieces('82');
    line.openQuantity = pieces('18');
  }
  return sample;
}

export const purchasingReceivingSample = createPurchasingReceivingSample();
