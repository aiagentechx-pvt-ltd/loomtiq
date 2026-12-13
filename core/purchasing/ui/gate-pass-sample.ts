import type { GatePass, GatePassResult, GatePassSheet } from '@loomtiq/contracts';
import { receivingSampleIds, receivingSamplePeople } from './purchasing-receiving-sample';

export const sampleGatePassCode = 'gp-0199b2a0-7c31-4abc-8def-000000000001';

const sampleGatePass: GatePass = {
  gatePassId: '0199b2a0-7c31-7abc-8def-120000000001',
  number: 'GP-00001',
  passCode: sampleGatePassCode,
  vehicleRef: 'VEH-0001',
  driverName: 'Driver One',
  sealRef: 'SEAL-001',
  issuedBy: { kind: 'buyer', ...receivingSamplePeople.counter },
  issuedAt: '2026-12-10T08:30:00.000Z',
};

/** What issuing the sample pass answers. */
export function sampleGatePassResult(commandId: string): GatePassResult {
  const { gatePassId, number, passCode } = sampleGatePass;
  return { commandId, gatePassId, number, passCode };
}

/** A pass for screen, memory-API and HTTP tests: two lines, five packages, issued unless `issued` is false (AC1, AC2). */
export function sampleGatePassSheet(
  expectedReceiptId: string = receivingSampleIds.expectedReceipt,
  options: { expectedReceiptNumber?: string | null; issued?: boolean } = {},
): GatePassSheet {
  const { expectedReceiptNumber = 'ER-00001', issued = true } = options;
  const purchaseOrder = { id: receivingSampleIds.purchaseOrder, number: 'PO-00001' };
  const item = { id: receivingSampleIds.item, code: 'ITEM-001', name: 'Sample item' };
  return {
    expectedReceipt: {
      id: expectedReceiptId,
      number: expectedReceiptNumber,
      status: 'submitted',
      supplier: { id: receivingSampleIds.supplier, code: 'SUP-001', name: 'First Supplier' },
      supplierDocumentRef: 'PL-0001',
      expectedArrivalDate: '2026-12-11',
      vehicleRef: null,
    },
    lines: [
      {
        purchaseOrder,
        lineNumber: 1,
        item,
        lotCode: 'LOT-1',
        packageCount: 3,
        quantity: { value: '300.000', unit: 'KGM' },
      },
      {
        purchaseOrder,
        lineNumber: 2,
        item,
        lotCode: null,
        packageCount: 2,
        quantity: { value: '200.000', unit: 'KGM' },
      },
    ],
    packageCount: 5,
    gatePass: issued ? structuredClone(sampleGatePass) : null,
  };
}
