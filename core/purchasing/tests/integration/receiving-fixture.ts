import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
  submitExpectedReceiptCommand,
  type PurchasingCommandOptions,
} from '../../index';
import { goodsReceipt, goodsReceiptLine, purchaseOrderLine } from '../../infra/schema';
import {
  callerWith,
  home,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
  type Directory,
} from './command-fixture';

export interface Parties {
  supplierId: string;
  itemId: string;
  locationId: string;
}

/** Saves an order of 10 EA and 5 KG, confirms it unless told not to, and returns its line ids in order. */
export function placeOrder(
  directory: Directory,
  parties: Parties,
  confirm = true,
): Promise<string[]> {
  return placeOrderWith(optionsFor(home(), directory), parties, confirm);
}

/** The same order, at the branch of the given options. */
export function placeOrderWith(
  options: PurchasingCommandOptions,
  parties: Parties,
  confirm = true,
): Promise<string[]> {
  return placeOrderOf(options, parties, { quantities: ORDERED_QUANTITIES, confirm });
}

/** An order with one line per quantity; returns its line ids in order. */
export async function placeOrderOf(
  options: PurchasingCommandOptions,
  parties: Parties,
  order: { quantities: readonly { value: string; unit: string }[]; confirm: boolean },
): Promise<string[]> {
  const { user } = home();
  const caller = await callerWith(user);
  const lines = order.quantities.map(({ value, unit }) => orderLineOf(parties.itemId, value, unit));
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody(parties, { lines }),
  );
  const orderId = saved.data.purchaseOrderId;
  if (order.confirm) {
    await executeCommand(caller, confirmPurchaseOrderCommand(options), {
      commandId: uuidv7(),
      purchaseOrderId: orderId,
      expectedVersion: 1,
    });
  }
  const stored = await readAs(user, (tx) =>
    tx.select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, orderId)),
  );
  return stored.sort((a, b) => a.lineNumber - b.lineNumber).map((line) => line.id);
}

/** The order's full quantity: what `draftBody` counts, so a confirm finds no difference. */
export const ORDERED_QUANTITIES = [
  { value: '10', unit: 'EA' },
  { value: '5', unit: 'KG' },
];

/** Small enough that dozens of expected receipts fit inside one order line's tolerance. */
export const SMALL_DECLARATION = [
  { value: '0.1', unit: 'EA' },
  { value: '0.1', unit: 'KG' },
];

/** Draft lines counting `counted` against the order lines in order, with no lot and no discrepancy. */
export function countedLines(
  parties: Parties,
  lineIds: string[],
  counted: { value: string; unit: string }[],
) {
  return counted.map((quantity, index) => ({
    lineId: null,
    purchaseOrderLineId: lineIds[index] ?? '',
    countedQuantity: quantity,
    toLocationId: parties.locationId,
    lot: null,
    units: [],
    discrepancies: [],
  }));
}

/** A draft body counting every line at its ordered quantity, with no lot and no discrepancy. */
export function draftBody(parties: Parties, lineIds: string[], overrides = {}) {
  return {
    commandId: uuidv7(),
    supplierId: parties.supplierId,
    expectedReceiptId: null,
    deliveryNoteRef: null,
    vehicleRef: null,
    goodsReceiptId: null,
    expectedVersion: null,
    lines: countedLines(parties, lineIds, ORDERED_QUANTITIES),
    ...overrides,
  };
}

/** What an expected receipt declares: a small quantity of each line unless quantities are given. */
export interface ExpectedPlan {
  lineIds: string[];
  arrival: string;
  supplierDocumentRef?: string;
  quantities?: { value: string; unit: string }[];
}

export function expectedReceiptBody(parties: Parties, plan: ExpectedPlan) {
  const quantities = plan.quantities ?? SMALL_DECLARATION;
  return {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    expectedArrivalDate: plan.arrival,
    supplierDocumentRef: plan.supplierDocumentRef ?? null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: plan.lineIds.map((purchaseOrderLineId, index) => ({
      purchaseOrderLineId,
      quantity: quantities[index],
      supplierLotCode: null,
      units: [],
    })),
  };
}

/**
 * Saves and submits an expected receipt for every order line, arriving on the given date. It
 * declares a small quantity unless the plan gives quantities, so many receipts can share a line;
 * pass `ORDERED_QUANTITIES` when the test goes on to confirm a goods receipt counted by `draftBody`.
 */
export async function submitExpected(
  directory: Directory,
  parties: Parties,
  plan: ExpectedPlan,
): Promise<string> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    saveExpectedReceiptCommand(options),
    expectedReceiptBody(parties, plan),
  );
  const id = saved.data.expectedReceiptId;
  await executeCommand(caller, submitExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId: id,
    expectedVersion: 1,
  });
  return id;
}

/** The stored receipt and its lines in line order. */
export function storedReceipt(id: string) {
  return readAs(home().user, async (tx) => ({
    receipt: (await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)))[0],
    lines: await tx
      .select()
      .from(goodsReceiptLine)
      .where(eq(goodsReceiptLine.goodsReceiptId, id))
      .orderBy(goodsReceiptLine.lineNumber),
  }));
}

/**
 * Puts a draft on an expected receipt that already has one, as older data can hold. A save refuses
 * a second open draft, so the link is written directly.
 */
export async function linkSecondDraft(goodsReceiptId: string, expectedReceiptId: string) {
  await readAs(home().user, (tx) =>
    tx.update(goodsReceipt).set({ expectedReceiptId }).where(eq(goodsReceipt.id, goodsReceiptId)),
  );
}
