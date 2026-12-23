import type { DispatchSheet } from '@loomtiq/contracts';

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

export const shippingSampleIds = {
  readyDispatch: sampleId(40, 1),
  shippedDispatch: sampleId(40, 2),
  clerk: sampleId(41, 1),
  guard: sampleId(41, 2),
  itemA: sampleId(42, 1),
  place: sampleId(43, 1),
  stockKey: sampleId(44, 1),
  handlingUnit: sampleId(45, 1),
  shipMovement: sampleId(46, 1),
} as const;

export const shippingSamplePassCode = 'dp-0199b2a0-7c31-4abc-8def-000000000001';

const clerk = { id: shippingSampleIds.clerk, name: 'Clerk One' };

/** Two sheets of the same branch: DSP-00001 is ready and DSP-00002 has gone through the gate. */
export function createShippingSample(): { ready: DispatchSheet; shipped: DispatchSheet } {
  const ready: DispatchSheet = {
    dispatchId: shippingSampleIds.readyDispatch,
    number: 'DSP-00001',
    status: 'ready',
    version: 1,
    branchName: 'Riverside plant',
    businessDate: '2026-12-01',
    customerName: 'First Customer',
    customerReference: 'CO-1001',
    destination: 'Port',
    vehicleRef: 'TRK-7781',
    driverName: 'Rahul K',
    sealRef: null,
    deliveryNoteRef: 'DN-1140',
    passNumber: 'GP-00001',
    passCode: shippingSamplePassCode,
    createdBy: clerk,
    createdAt: '2026-12-01T06:00:00.000Z',
    shipped: null,
    lines: [
      {
        lineNumber: 1,
        stockKeyId: shippingSampleIds.stockKey,
        item: { id: shippingSampleIds.itemA, code: 'item_a', name: 'Item A' },
        variant: null,
        place: { id: shippingSampleIds.place, code: 'DOCK-1' },
        lotCode: 'L-2190',
        quantity: { value: '12.000000', unit: 'H87' },
        handlingUnit: {
          id: shippingSampleIds.handlingUnit,
          code: 'C1',
          typeKey: 'package',
        },
        namedUnit: { id: shippingSampleIds.handlingUnit, code: 'C1' },
      },
    ],
    unitCount: 1,
  };
  const shipped: DispatchSheet = {
    ...ready,
    dispatchId: shippingSampleIds.shippedDispatch,
    number: 'DSP-00002',
    status: 'shipped',
    version: 2,
    customerReference: 'CO-1002',
    vehicleRef: 'TRK-7782',
    passNumber: 'GP-00002',
    passCode: 'dp-0199b2a0-7c31-4abc-8def-000000000002',
    shipped: {
      at: '2026-12-01T09:00:00.000Z',
      by: { id: shippingSampleIds.guard, name: 'Guard One' },
      movementIds: [shippingSampleIds.shipMovement],
    },
  };
  return { ready, shipped };
}
