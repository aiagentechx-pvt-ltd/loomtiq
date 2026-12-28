import type {
  DockDoor,
  GatePassSheet,
  GateStop,
  GateStopReason,
  GateVisit,
  WaitingStatus,
} from '@loomtiq/contracts';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const gateSampleIds = {
  visit: sampleId(20, 1),
  expectedReceipt: sampleId(21, 1),
  expectedReceiptOther: sampleId(21, 2),
  guard: sampleId(22, 1),
  gatePass: sampleId(23, 1),
  supplier: sampleId(24, 1),
  stop: sampleId(25, 1),
  dockDoor: sampleId(32, 1),
  dockDoorOther: sampleId(32, 2),
  dockDoorThird: sampleId(32, 3),
} as const;

export const gateSamplePeople = {
  guard: { id: gateSampleIds.guard, name: 'Guard One' },
} as const;

/** The code a scan of the sample gate pass reads. */
export const gateSamplePassCode = 'gp-0199b2a0-7c31-4abc-8def-000000000001';

const bdt = (amount: string) => ({ amount, currency: 'BDT' });

/** What the edition lists, one of them with a note the guard must write. */
export const gateSampleStopReasons: readonly GateStopReason[] = [
  { code: 'papers_missing', label: 'Papers missing', noteRequired: false },
  { code: 'other', label: 'Other', noteRequired: true },
];

/** Three dock doors in use. No vehicle is on one, so the sample visit waits for a door. */
export const gateSampleDoors: readonly Omit<DockDoor, 'vehicleOnDoor'>[] = [
  { id: gateSampleIds.dockDoor, code: 'DOCK-1', name: 'Dock 1', status: 'active', version: 1 },
  { id: gateSampleIds.dockDoorOther, code: 'DOCK-2', name: 'Dock 2', status: 'active', version: 1 },
  { id: gateSampleIds.dockDoorThird, code: 'DOCK-3', name: 'Dock 3', status: 'active', version: 1 },
];

/** The expected receipt of the sample held vehicle. */
export const heldReceiptChoice = {
  expectedReceiptId: gateSampleIds.expectedReceiptOther,
  expectedReceiptNumber: 'ER-7702',
  supplier: { code: 'SUP-002', name: 'Second Supplier' },
} as const;

/** A vehicle held for its papers, 42 minutes before the instant it was read. */
export function createHeldStopSample(): GateStop {
  return {
    id: gateSampleIds.stop,
    status: 'held',
    vehicleRef: 'TRK-5120',
    driverName: 'Imran S',
    expectedReceipts: [
      { id: heldReceiptChoice.expectedReceiptId, number: heldReceiptChoice.expectedReceiptNumber },
    ],
    reasonCode: 'papers_missing',
    note: null,
    photoFileIds: [],
    stoppedBy: gateSamplePeople.guard,
    stoppedAt: '2026-12-01T07:18:00.000Z',
    decision: null,
    heldSeconds: 2520,
    asOf: '2026-12-01T08:00:00.000Z',
  };
}

/** One on-site visit and a matching waiting status for the sample receipt. */
export function createGateSample(): {
  visit: GateVisit;
  waitingStatus: WaitingStatus;
  choice: {
    expectedReceiptId: string;
    expectedReceiptNumber: string;
    supplier: { code: string; name: string };
  };
} {
  const choice = {
    expectedReceiptId: gateSampleIds.expectedReceipt,
    expectedReceiptNumber: 'ER-7701',
    supplier: { code: 'SUP-001', name: 'First Supplier' },
  };
  const visit: GateVisit = {
    id: gateSampleIds.visit,
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul K',
    gateInAt: '2026-12-01T07:00:00.000Z',
    gateOutAt: null,
    recordedBy: gateSamplePeople.guard,
    expectedReceipts: [{ id: choice.expectedReceiptId, number: choice.expectedReceiptNumber }],
    stop: null,
    dockDoor: null,
  };
  const waitingStatus: WaitingStatus = {
    expectedReceiptId: choice.expectedReceiptId,
    gateVisitId: visit.id,
    gateInAt: visit.gateInAt,
    gateOutAt: null,
    asOf: '2026-12-01T08:00:00.000Z',
    phase: 'waiting',
    terms: { freeMinutes: 30, ratePerHour: bdt('600.00') },
    waitingSeconds: 3600,
    chargeableMinutes: 30,
    amount: bdt('300.00'),
    heldStop: null,
  };
  return { visit, waitingStatus, choice };
}

/** The sheet of a gate pass for the sample receipt, signed by the supplier portal. */
export function createGatePassSheet(
  expectedArrivalDate: string,
  sealRef: string | null = null,
): GatePassSheet {
  const { choice } = createGateSample();
  return {
    expectedReceipt: {
      id: choice.expectedReceiptId,
      number: choice.expectedReceiptNumber,
      status: 'submitted',
      supplier: { id: gateSampleIds.supplier, ...choice.supplier },
      supplierDocumentRef: null,
      expectedArrivalDate,
      vehicleRef: null,
    },
    lines: [],
    packageCount: 120,
    gatePass: {
      gatePassId: gateSampleIds.gatePass,
      number: 'GP-00001',
      passCode: gateSamplePassCode,
      vehicleRef: 'TRK-4471',
      driverName: 'Rahul K',
      sealRef,
      issuedBy: { kind: 'supplier', id: gateSampleIds.supplier, name: 'First Supplier' },
      issuedAt: '2026-12-01T06:00:00.000Z',
    },
  };
}
