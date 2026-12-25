import { uuidv7 } from '@loomtiq/db';
import { receiptLinesFor } from './host-support';
import {
  locationIdOf,
  type InspectionShift,
  type Step,
  type useInspectionHost,
} from './inspection-host-support';

type InspectionHost = Pick<
  ReturnType<typeof useInspectionHost>,
  'step' | 'saveDraftReceipt' | 'confirmReceipt'
>;

const PALLET = { code: 'PAL-1', typeKey: 'pallet' };
/** A short line the clerk marks for inspection, so the receipt raises a request. */
const SHORT_MARKED_INSPECT = {
  kind: 'short',
  quantity: { value: '1', unit: 'H87' },
  reasonCode: 'count_difference',
  disposition: 'inspect',
  note: null,
  photoFileIds: [],
};

export const THREAD_CODE = 'THR-POLY-01';
const THREAD_RECEIPT_INDEX = 1;

interface ThreadCartons {
  cartonCount: number;
  cartonPieces: string;
  /** What the cartons hold together. */
  linePieces: string;
  /** Turns handling-unit tracking on for the thread, which has no stock and no policy in the demo. */
  keptInUnits: boolean;
  /** With `keptInUnits`, also turns lot tracking on for the thread. */
  trackedByLot?: boolean;
  /** The lot on the receipt line. */
  lotCode?: string;
  /** The lot each carton declares, in carton order; one left out declares none. */
  cartonLotCodes?: readonly string[];
}

interface AnnouncedReceipt {
  expectedReceiptId: string;
  supplier: { id: string };
  lines: {
    purchaseOrderLineId: string;
    item: { code: string };
    quantity: { value: string; unit: string };
    supplierLotCode: string | null;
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

async function trackThreadCartons(
  step: Step,
  shift: InspectionShift,
  item: { itemId: string; lotTracked: boolean },
): Promise<void> {
  await step(shift, {
    method: 'POST',
    path: '/v1/inventory/tracking-policy/dimensions',
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      itemId: item.itemId,
      lotTracked: item.lotTracked,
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
    await trackThreadCartons(step, shift, {
      itemId: threadLine.item.id,
      lotTracked: cartons.trackedByLot ?? false,
    });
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
            lotCode: cartons.cartonLotCodes?.[index] ?? null,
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

/**
 * The thread has no stock yet, so it can be kept in handling units. The seeded announcement of it
 * has no cartons, so it is voided and announced again with them, which are received on one pallet
 * into the place and marked for inspection. Gives the draft, ready to confirm.
 */
export async function draftMarkedCartons(
  { step, saveDraftReceipt }: Pick<InspectionHost, 'step' | 'saveDraftReceipt'>,
  shift: InspectionShift,
  cartons: ThreadCartons & { placeCode: string },
): Promise<{ goodsReceiptId: string; version: number }> {
  const detail = await announceThreadCartons(step, shift, cartons);
  const lot = cartons.lotCode === undefined ? null : { code: cartons.lotCode, attributes: [] };
  const draft = await saveDraftReceipt(shift, {
    bearer: shift.owner,
    supplierId: detail.supplier.id,
    expectedReceiptId: detail.expectedReceiptId,
    lines: receiptLinesFor(detail.lines, THREAD_CODE, () =>
      locationIdOf(shift, cartons.placeCode),
    ).map((line) => ({ ...line, lot, discrepancies: [SHORT_MARKED_INSPECT] })),
  });
  const { goodsReceiptId } = draft;
  for (const unit of detail.lines.flatMap((line) => line.units)) {
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/received-units`,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId,
        packageId: unit.unitId,
        attributes: [],
        pallet: PALLET,
      },
    });
  }
  await step(shift, {
    method: 'POST',
    path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/pallets/close`,
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      businessDate: shift.seeded.businessDate,
      goodsReceiptId,
      palletCode: PALLET.code,
    },
  });
  return draft;
}

/** Drafts the marked cartons and confirms their receipt. */
export async function receiveMarkedCartons(
  host: InspectionHost,
  shift: InspectionShift,
  cartons: ThreadCartons & { placeCode: string },
): Promise<void> {
  const draft = await draftMarkedCartons(host, shift, cartons);
  // A shortage beyond tolerance needs a confirmer who did not enter it.
  await host.confirmReceipt(shift, shift.approver, draft);
}
