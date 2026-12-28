import type { DeliveryRow, InboundBoardRow, StockCountRow, WorklistRow } from '@loomtiq/contracts';
import { readyRequestSample } from '@loomtiq/quality/ui';

const MS_PER_HOUR = 3_600_000;

export const decisionsReadAt = Date.parse('2026-12-24T12:00:00.000Z');

/** The instant that many hours before the samples are read. */
export function hoursAgo(hours: number): string {
  return new Date(decisionsReadAt - hours * MS_PER_HOUR).toISOString();
}

/** Waits 26 hours. */
export const waitingLot: WorklistRow = {
  ...readyRequestSample,
  state: 'awaiting_decision',
  decisionWaitingSince: hoursAgo(26),
};

/** In review for 19 hours, with three discrepancies. */
export const disputedReceipt: InboundBoardRow = {
  expectedReceiptId: '0199b2a0-7c31-7abc-8def-710000000001',
  expectedReceiptNumber: 'ER-0918',
  goodsReceiptId: '0199b2a0-7c31-7abc-8def-710000000002',
  goodsReceiptNumber: null,
  supplier: { id: '0199b2a0-7c31-7abc-8def-710000000003', code: 'SUP-001', name: 'First Supplier' },
  expectedArrivalDate: '2026-12-23',
  supplierDocumentRef: null,
  vehicleRef: null,
  lineCount: 1,
  declaredUnitCount: 0,
  purchaseOrderNumbers: ['PO-0001'],
  packageCounts: [],
  receivingStartedAt: hoursAgo(21),
  reviewStartedAt: hoursAgo(19),
  arrivedAt: hoursAgo(22),
  confirmedAt: null,
  discrepancyCount: 3,
  isLate: false,
  stage: 'in_review',
  stillExpectedLineCount: 0,
  stillExpectedPackageCount: 0,
  stillExpectedSince: null,
  gateStop: null,
};

/** Counted 8 hours ago; two lines differ. */
export const differingCount: StockCountRow = {
  stockCountId: '0199b2a0-7c31-7abc-8def-720000000001',
  number: 'CNT-0007',
  state: 'review',
  blind: true,
  places: [
    { id: '0199b2a0-7c31-7abc-8def-720000000002', code: 'STO-B1' },
    { id: '0199b2a0-7c31-7abc-8def-720000000003', code: 'STO-B2' },
  ],
  itemCount: 0,
  lineCount: 40,
  countedLineCount: 40,
  openedOn: '2026-12-24',
  frozenAt: hoursAgo(12),
  openedBy: { id: '0199b2a0-7c31-7abc-8def-720000000004', name: 'Counter' },
  finishedAt: hoursAgo(8),
  varianceLineCount: 2,
};

/** Stopped 31 hours ago after three tries; queued long before. */
export const failedDocument: DeliveryRow = {
  deliveryId: '0199b2a0-7c31-7abc-8def-730000000001',
  connection: { id: '0199b2a0-7c31-7abc-8def-730000000002', name: 'Second system' },
  flowKey: 'goods_receipt',
  movementId: '0199b2a0-7c31-7abc-8def-730000000003',
  documentCode: 'GR-77120',
  businessDate: '2026-12-22',
  status: 'error',
  errorClass: 'data',
  message: 'The unit KGM is not mapped.',
  dataTries: 3,
  transientFailures: 0,
  attemptCount: 3,
  queuedAt: hoursAgo(50),
  lastAttemptAt: hoursAgo(31),
  nextAttemptAt: null,
};
