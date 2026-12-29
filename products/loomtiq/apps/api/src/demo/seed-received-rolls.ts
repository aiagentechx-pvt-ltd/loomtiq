import { uuidv7 } from '@loomtiq/db';
import {
  confirmGoodsReceiptCommand,
  readReceivedPackages,
  recordReceivedUnitCommand,
  saveGoodsReceiptDraftCommand,
  type DatedCommandOptions,
} from '@loomtiq/purchasing';
import { executeCommand } from '@loomtiq/write';
import {
  announceDelivery,
  demoPurchasingOptions,
  orderLineIdOf,
  placeConfirmedOrder,
  supplierOf,
  type DocumentSeedInput,
  type PlacedOrder,
  type ReceivedRollOrder,
} from './seed-documents';
import { idOf, quantityOf } from './seed-issue';

export interface ReceivedRollsSeedInput extends DocumentSeedInput {
  readonly locationIds: Readonly<Record<string, string>>;
}

interface RollReceivingInput extends ReceivedRollsSeedInput {
  readonly order: ReceivedRollOrder;
  readonly purchasing: DatedCommandOptions;
}

interface DraftReceipt {
  readonly goodsReceiptId: string;
  readonly version: number;
}

/** Orders, announces and receives the rolls that wait for inspection; returns the order's id. */
export async function seedReceivedRolls(
  input: ReceivedRollsSeedInput & { readonly order: ReceivedRollOrder },
): Promise<string> {
  const { order } = input;
  const purchasing = demoPurchasingOptions(input);
  const placed = await placeConfirmedOrder({ ...input, purchasing });
  const expectedReceiptId = await announceDelivery({
    ...input,
    purchasing,
    placed,
    supplierDocumentRef: order.deliveryNoteRef,
  });
  const draft = await saveRollReceiptDraft({ ...input, purchasing }, { placed, expectedReceiptId });
  await recordRollsOnPallet({ ...input, purchasing }, draft.goodsReceiptId);
  await executeCommand(input.caller, confirmGoodsReceiptCommand(purchasing), {
    commandId: uuidv7(),
    businessDate: input.today,
    goodsReceiptId: draft.goodsReceiptId,
    expectedVersion: draft.version,
  });
  return placed.purchaseOrderId;
}

async function saveRollReceiptDraft(
  input: RollReceivingInput,
  delivery: { readonly placed: PlacedOrder; readonly expectedReceiptId: string },
): Promise<DraftReceipt> {
  const { lines, vehicleRef, deliveryNoteRef, receivedInto } = input.order;
  const toLocationId = idOf(input.locationIds, receivedInto.locationCode, 'location');
  const saved = await executeCommand(input.caller, saveGoodsReceiptDraftCommand(input.purchasing), {
    commandId: uuidv7(),
    businessDate: input.today,
    supplierId: supplierOf(input.supplierIds, input.order),
    expectedReceiptId: delivery.expectedReceiptId,
    deliveryNoteRef,
    vehicleRef,
    goodsReceiptId: null,
    expectedVersion: null,
    lines: lines.map((line, index) => ({
      lineId: null,
      purchaseOrderLineId: orderLineIdOf(delivery.placed, index),
      countedQuantity: quantityOf(line.itemCode, line.value),
      toLocationId,
      lot: { code: line.packages.lotCode, attributes: [] },
      units: [],
      discrepancies: [],
    })),
  });
  return saved.data;
}

/** Records every declared roll on one pallet, as the field app's scans do. */
async function recordRollsOnPallet(
  input: RollReceivingInput,
  goodsReceiptId: string,
): Promise<void> {
  const { purchasing } = input;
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
      pallet: input.order.receivedInto.pallet,
    });
  }
}
