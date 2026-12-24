import type { DeliveryDetail, OutboundRecord } from '@loomtiq/contracts';
import { integrationSampleIds, sampleId } from './integration-sample';

/** After this many tries on the document itself, a delivery stops (design §10). */
const DATA_TRIES = 3;
const STOPPED_RECEIPTS = 12;
const FIRST_ISSUE = STOPPED_RECEIPTS + 1;
const HELD_ISSUES = 2;

const recordHeader = {
  branch: { id: integrationSampleIds.secondBranch, code: 'B-02' },
  businessDate: '2026-12-01',
  occurredAt: '2026-12-01T06:05:00.000Z',
  reversalOf: null,
};

const recordLine = {
  lineNumber: 1,
  item: { id: sampleId(66, 1), code: 'item_a' },
  variant: null,
  quantity: { value: '12.5', unit: 'KGM' },
  baseQuantity: { value: '12.5', unit: 'KGM' },
  lotCode: null,
  owner: { kind: 'own', party: null },
  toLocation: { id: sampleId(67, 1), code: 'LOC-A' },
  status: 'available' as const,
};

function sampleDelivery(index: number, record: OutboundRecord): DeliveryDetail {
  return {
    deliveryId: sampleId(60, index),
    connection: { id: integrationSampleIds.failingConnection, name: 'Second system' },
    flowKey: record.kind,
    movementId: record.movementId,
    documentCode: null,
    businessDate: record.businessDate,
    status: 'error',
    errorClass: 'data',
    message: 'The unit KGM is not mapped.',
    dataTries: DATA_TRIES,
    transientFailures: 0,
    attemptCount: DATA_TRIES,
    queuedAt: record.occurredAt,
    lastAttemptAt: '2026-12-01T09:10:04.000Z',
    nextAttemptAt: null,
    record,
    externalReference: null,
    closedBy: null,
    closeReason: null,
    attempts: ['07', '08', '09'].map((hour, tried) => ({
      attemptNumber: tried + 1,
      runId: sampleId(61, tried + 1),
      trigger: tried === 0 ? 'first_try' : 'retry',
      startedAt: `2026-12-01T${hour}:10:00.000Z`,
      finishedAt: `2026-12-01T${hour}:10:04.000Z`,
      outcome: 'failed',
      errorClass: 'data',
      message: 'The unit KGM is not mapped.',
      sandbox: false,
    })),
  };
}

function stoppedReceipt(index: number): DeliveryDetail {
  const number = `GR-${String(index).padStart(5, '0')}`;
  const delivery = sampleDelivery(index, {
    ...recordHeader,
    kind: 'goods_receipt',
    movementId: sampleId(62, index),
    commandId: sampleId(63, index),
    goodsReceipt: { id: sampleId(64, index), number },
    supplier: { id: sampleId(65, 1), code: 'supplier_a' },
    lines: [{ ...recordLine, purchaseOrder: null }],
  });
  return { ...delivery, documentCode: number };
}

/** It has no number of its own, and the external system's period is closed. */
function heldIssue(index: number): DeliveryDetail {
  const delivery = sampleDelivery(index, {
    ...recordHeader,
    kind: 'production_issue',
    movementId: sampleId(62, index),
    commandId: sampleId(63, index),
    sourceDocument: null,
    lines: [{ ...recordLine, fromLocation: { id: sampleId(67, 2), code: 'LOC-B' } }],
  });
  return {
    ...delivery,
    status: 'held',
    errorClass: 'period_closed',
    message: 'The period of 1 Dec 2026 is closed.',
    dataTries: 0,
  };
}

/** The error queue of the second sample connection. The hub's open errors are counted from it. */
export const deliverySamples: readonly DeliveryDetail[] = [
  ...Array.from({ length: STOPPED_RECEIPTS }, (_, place) => stoppedReceipt(place + 1)),
  ...Array.from({ length: HELD_ISSUES }, (_, place) => heldIssue(FIRST_ISSUE + place)),
];
