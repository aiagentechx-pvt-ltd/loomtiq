import { uuidv7 } from '@loomtiq/db';
import type { InspectionShift, Step } from './inspection-host-support';

export const THREAD_CODE = 'THR-POLY-01';
const THREAD_RECEIPT_INDEX = 1;

interface ThreadCartons {
  cartonCount: number;
  cartonPieces: string;
  /** What the cartons hold together. */
  linePieces: string;
  /** Turns handling-unit tracking on for the thread, which has no stock and no policy in the demo. */
  keptInUnits: boolean;
}

interface AnnouncedReceipt {
  expectedReceiptId: string;
  supplier: { id: string };
  lines: {
    purchaseOrderLineId: string;
    item: { code: string };
    quantity: { value: string; unit: string };
    units: { unitId: string }[];
  }[];
}

/** Voids the seeded announcement of the thread, and gives its supplier and thread line. */
async function voidSeededAnnouncement(step: Step, shift: InspectionShift) {
  const seededId = shift.seeded.expectedReceiptIds[THREAD_RECEIPT_INDEX];
  if (!seededId) {
    throw new Error('The announcement needs the seeded expected receipt of the thread');
  }
  const seeded = await step<{
    version: number;
    supplier: { id: string };
    lines: { purchaseOrderLineId: string; item: { id: string; code: string } }[];
  }>(shift, {
    method: 'GET',
    path: `/v1/purchasing/expected-receipts/${seededId}`,
    bearer: shift.owner,
  });
  const threadLine = seeded.lines.find((line) => line.item.code === THREAD_CODE);
  if (!threadLine) {
    throw new Error('Expected a thread line on the seeded expected receipt');
  }
  await step(shift, {
    method: 'POST',
    path: `/v1/purchasing/expected-receipts/${seededId}/void`,
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      expectedReceiptId: seededId,
      expectedVersion: seeded.version,
      reason: 'Announced again with its cartons',
    },
  });
  return { supplierId: seeded.supplier.id, threadLine };
}

async function keepInUnits(step: Step, shift: InspectionShift, itemId: string): Promise<void> {
  await step(shift, {
    method: 'POST',
    path: '/v1/inventory/tracking-policy/dimensions',
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      itemId,
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
    },
  });
}

/**
 * The seeded announcement of the thread has no cartons, so it is voided and announced again with
 * them. Gives the new expected receipt with the ids of its cartons.
 */
export async function announceThreadCartons(
  step: Step,
  shift: InspectionShift,
  cartons: ThreadCartons,
): Promise<AnnouncedReceipt> {
  const { supplierId, threadLine } = await voidSeededAnnouncement(step, shift);
  if (cartons.keptInUnits) {
    await keepInUnits(step, shift, threadLine.item.id);
  }
  const announced = await step<{ expectedReceiptId: string }>(shift, {
    method: 'POST',
    path: '/v1/purchasing/expected-receipts',
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId,
      expectedArrivalDate: shift.seeded.businessDate,
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines: [
        {
          purchaseOrderLineId: threadLine.purchaseOrderLineId,
          quantity: { value: cartons.linePieces, unit: 'H87' },
          supplierLotCode: null,
          units: Array.from({ length: cartons.cartonCount }, (_, index) => ({
            label: `CARTON-${index + 1}`,
            typeKey: 'carton',
            quantity: { value: cartons.cartonPieces, unit: 'H87' },
            attributes: [],
          })),
        },
      ],
    },
  });
  const { expectedReceiptId } = announced;
  await step(shift, {
    method: 'POST',
    path: `/v1/purchasing/expected-receipts/${expectedReceiptId}/submit`,
    bearer: shift.owner,
    body: { commandId: uuidv7(), expectedReceiptId, expectedVersion: 1 },
  });
  const detail = await step<Omit<AnnouncedReceipt, 'expectedReceiptId'>>(shift, {
    method: 'GET',
    path: `/v1/purchasing/expected-receipts/${expectedReceiptId}`,
    bearer: shift.owner,
  });
  return { expectedReceiptId, supplier: detail.supplier, lines: detail.lines };
}
