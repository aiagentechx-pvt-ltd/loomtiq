import type { GatePassSheet, InboundBoardRow } from '@loomtiq/contracts';

const EXPECTED_RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000003';
const GOODS_RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000004';
export const PASS_CODE = 'gp-7b0c2a4e-51d3-4f7a-9c1e-2f64d80b1a55';
const supplier = {
  id: '0190a3c4-0000-7000-8000-000000000005',
  code: 'SUP-1',
  name: 'Karnatak Weaving Mills',
};
/** The gate pass sheet of the delivery in `unloadingRow`. */
export const passSheet: GatePassSheet = {
  expectedReceipt: {
    id: EXPECTED_RECEIPT_ID,
    number: 'ER-0001',
    status: 'submitted',
    supplier,
    supplierDocumentRef: 'INV-7781',
    expectedArrivalDate: '2026-12-24',
    vehicleRef: 'TN-09-1234',
  },
  lines: [],
  packageCount: 0,
  gatePass: null,
};
/** A delivery being unloaded, as the inbound board has it. */
export const unloadingRow: InboundBoardRow = {
  expectedReceiptId: EXPECTED_RECEIPT_ID,
  expectedReceiptNumber: 'ER-0001',
  goodsReceiptId: GOODS_RECEIPT_ID,
  goodsReceiptNumber: 'GR-0001',
  supplier,
  expectedArrivalDate: '2026-12-24',
  supplierDocumentRef: 'INV-7781',
  vehicleRef: 'TN-09-1234',
  lineCount: 2,
  declaredUnitCount: 10,
  purchaseOrderNumbers: ['PO-1'],
  packageCounts: [],
  receivingStartedAt: '2026-12-24T03:20:00.000Z',
  arrivedAt: '2026-12-24T03:00:00.000Z',
  confirmedAt: null,
  discrepancyCount: 0,
  isLate: false,
  stage: 'unloading',
  stillExpectedLineCount: 0,
  stillExpectedPackageCount: 0,
  stillExpectedSince: null,
  gateStop: null,
};
