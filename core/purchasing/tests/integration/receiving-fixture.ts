import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  savePurchaseOrderCommand,
  type PurchasingCommandOptions,
} from '../../index';
import { purchaseOrderLine } from '../../infra/schema';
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
export async function placeOrder(
  directory: Directory,
  parties: Parties,
  confirm = true,
): Promise<string[]> {
  const at = home();
  const caller = await callerWith(at.user);
  const options: PurchasingCommandOptions = optionsFor(at, directory);
  const lines = [orderLineOf(parties.itemId, '10', 'EA'), orderLineOf(parties.itemId, '5', 'KG')];
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody(parties, { lines }),
  );
  const orderId = saved.data.purchaseOrderId;
  if (confirm) {
    await executeCommand(caller, confirmPurchaseOrderCommand(options), {
      commandId: uuidv7(),
      purchaseOrderId: orderId,
      expectedVersion: 1,
    });
  }
  const stored = await readAs(at.user, (tx) =>
    tx.select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, orderId)),
  );
  return stored.sort((a, b) => a.lineNumber - b.lineNumber).map((line) => line.id);
}

/** A draft body counting every line at its ordered quantity, with no lot and no discrepancy. */
export function draftBody(parties: Parties, lineIds: string[], overrides = {}) {
  const line = (purchaseOrderLineId: string, value: string, unit: string) => ({
    lineId: null,
    purchaseOrderLineId,
    countedQuantity: { value, unit },
    toLocationId: parties.locationId,
    lot: null,
    units: [],
    discrepancies: [],
  });
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    supplierId: parties.supplierId,
    expectedReceiptId: null,
    deliveryNoteRef: null,
    vehicleRef: null,
    goodsReceiptId: null,
    expectedVersion: null,
    lines: [line(lineIds[0] ?? '', '10', 'EA'), line(lineIds[1] ?? '', '5', 'KG')],
    ...overrides,
  };
}
