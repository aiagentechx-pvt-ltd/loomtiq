import type { GateVisit, WaitingStatus } from '@loomtiq/contracts';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const gateSampleIds = {
  visit: sampleId(20, 1),
  expectedReceipt: sampleId(21, 1),
  expectedReceiptOther: sampleId(21, 2),
  guard: sampleId(22, 1),
} as const;

export const gateSamplePeople = {
  guard: { id: gateSampleIds.guard, name: 'Guard One' },
} as const;

const bdt = (amount: string) => ({ amount, currency: 'BDT' });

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
  };
  return { visit, waitingStatus, choice };
}
