import { uuidv7 } from '@loomtiq/db';
import {
  confirmGoodsReceiptCommand,
  readReceivedPackages,
  recordReceivedUnitCommand,
  saveGoodsReceiptDraftCommand,
} from '@loomtiq/purchasing';
import { executeCommand } from '@loomtiq/write';
import { demoReceivedRollOrder } from './seed-data';
import {
  announceDelivery,
  demoPurchasingOptions,
  placeConfirmedOrder,
  supplierOf,
  type DocumentSeedInput,
  type PlacedOrder,
} from './seed-documents';
import { idOf, quantityOf } from './seed-issue';

export interface ReceivedRollsSeedInput extends DocumentSeedInput {
  readonly locationIds: Readonly<Record<string, string>>;
}

interface DraftReceipt {
  readonly goodsReceiptId: string;
  readonly version: number;
}

const DELIVERY_NOTE_REF = 'DN-ROLLS-1';

/** Orders, announces and receives the rolls that wait for inspection; returns the order's id. */
export async function seedReceivedRolls(input: ReceivedRollsSeedInput): Promise<string> {
  const purchasing = demoPurchasingOptions(input);
  const placed = await placeConfirmedOrder({ ...input, purchasing, order: demoReceivedRollOrder });
  const expectedReceiptId = await announceDelivery({
    ...input,
    purchasing,
    order: demoReceivedRollOrder,
    placed,
    supplierDocumentRef: DELIVERY_NOTE_REF,
  });
  const draft = await saveRollReceiptDraft(input, { placed, expectedReceiptId });
  await recordRollsOnPallet(input, draft.goodsReceiptId);
  await executeCommand(input.caller, confirmGoodsReceiptCommand(purchasing), {
    commandId: uuidv7(),
    businessDate: input.today,
    goodsReceiptId: draft.goodsReceiptId,
    expectedVersion: draft.version,
  });
  return placed.purchaseOrderId;
}

async function saveRollReceiptDraft(
  input: ReceivedRollsSeedInput,
  delivery: { readonly placed: PlacedOrder; readonly expectedReceiptId: string },
): Promise<DraftReceipt> {
  const { lines, vehicleRef, receivedInto } = demoReceivedRollOrder;
  const toLocationId = idOf(input.locationIds, receivedInto.locationCode, 'location');
  const saved = await executeCommand(
    input.caller,
    saveGoodsReceiptDraftCommand(demoPurchasingOptions(input)),
    {
      commandId: uuidv7(),
      businessDate: input.today,
      supplierId: supplierOf(input.supplierIds, demoReceivedRollOrder),
      expectedReceiptId: delivery.expectedReceiptId,
      deliveryNoteRef: DELIVERY_NOTE_REF,
      vehicleRef,
      goodsReceiptId: null,
      expectedVersion: null,
      lines: lines.map((line, index) => ({
        lineId: null,
        purchaseOrderLineId: delivery.placed.lineIds[index],
        countedQuantity: quantityOf(line.itemCode, line.value),
        toLocationId,
        lot: null,
        units: [],
        discrepancies: [],
      })),
    },
  );
  return saved.data;
}

/** Records every declared roll on one pallet, as the field app's scans do. */
async function recordRollsOnPallet(
  input: ReceivedRollsSeedInput,
  goodsReceiptId: string,
): Promise<void> {
  const purchasing = demoPurchasingOptions(input);
  const { db, auth, resolver } = input.actor;
  const declared = await readReceivedPackages(
    { db, auth, resolver, ports: purchasing.ports, activeBranchId: input.branchId },
    goodsReceiptId,
  );
  for (const roll of declared.rows) {
    await executeCommand(input.caller, recordReceivedUnitCommand(purchasing), {
      commandId: uuidv7(),
      businessDate: input.today,
      goodsReceiptId,
      packageId: roll.packageId,
      attributes: [],
      pallet: demoReceivedRollOrder.receivedInto.pallet,
    });
  }
}
