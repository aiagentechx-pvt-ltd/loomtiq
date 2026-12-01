import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
  submitExpectedReceiptCommand,
  type PurchasingCommandOptions,
} from '@loomtiq/purchasing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import {
  NUMBER_SERIES,
  demoArrivalDate,
  demoCurrency,
  demoItems,
  demoOrderDate,
  demoPurchaseOrders,
} from './seed-data';
import type { SeedActor } from './seed-context';

export async function seedNumberSeries(input: {
  readonly actor: SeedActor;
  readonly companyId: string;
}): Promise<void> {
  await withScopedTransaction(
    input.actor.db,
    input.actor.auth,
    input.actor.resolver,
    async (tx) => {
      for (const series of NUMBER_SERIES) {
        await saveSeries(tx, {
          tenantId: input.actor.auth.tenantId,
          actorId: input.actor.auth.userId,
          companyId: input.companyId,
          documentType: series.documentType,
          template: series.template,
        });
      }
    },
  );
}

export async function seedOrdersAndReceipts(input: {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly companyId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly supplierId: string;
}): Promise<{ purchaseOrderIds: string[]; expectedReceiptIds: string[] }> {
  const purchasing: PurchasingCommandOptions = {
    branchId: input.branchId,
    companyId: input.companyId,
    ports: input.ports.purchasing,
    granted: input.actor.granted,
  };
  const placed = await placeConfirmedOrders({ ...input, purchasing });
  const expectedReceiptIds = await submitReceiptsForOrders({
    caller: input.caller,
    purchasing,
    supplierId: input.supplierId,
    placed,
  });
  return { purchaseOrderIds: placed.map((row) => row.purchaseOrderId), expectedReceiptIds };
}

async function placeConfirmedOrders(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly supplierId: string;
}): Promise<{ purchaseOrderId: string; lineIds: string[] }[]> {
  const placed: { purchaseOrderId: string; lineIds: string[] }[] = [];
  for (const order of demoPurchaseOrders) {
    const lineIds = order.lines.map(() => uuidv7());
    const lines = order.lines.map((line, index) => orderLineBody(input.itemIds, line, lineIds[index]));
    const saved = await executeCommand(input.caller, savePurchaseOrderCommand(input.purchasing), {
      commandId: uuidv7(),
      purchaseOrderId: null,
      expectedVersion: null,
      supplierId: input.supplierId,
      orderDate: demoOrderDate,
      currency: demoCurrency,
      note: order.note,
      source: null,
      lines,
    });
    await executeCommand(input.caller, confirmPurchaseOrderCommand(input.purchasing), {
      commandId: uuidv7(),
      purchaseOrderId: saved.data.purchaseOrderId,
      expectedVersion: 1,
    });
    placed.push({ purchaseOrderId: saved.data.purchaseOrderId, lineIds });
  }
  return placed;
}

async function submitReceiptsForOrders(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly supplierId: string;
  readonly placed: { purchaseOrderId: string; lineIds: string[] }[];
}): Promise<string[]> {
  const expectedReceiptIds: string[] = [];
  for (let index = 0; index < demoPurchaseOrders.length; index += 1) {
    const order = demoPurchaseOrders[index];
    const placed = input.placed[index];
    if (!order || !placed) {
      throw new Error('Purchase order lines were not stored.');
    }
    const lines = order.lines.map((line, lineIndex) => {
      const sample = demoItems.find((row) => row.code === line.itemCode);
      const purchaseOrderLineId = placed.lineIds[lineIndex];
      if (!sample || !purchaseOrderLineId) {
        throw new Error(`Demo PO line ${line.itemCode} is missing.`);
      }
      return {
        purchaseOrderLineId,
        quantity: { value: line.value, unit: sample.unitCode },
        supplierLotCode: null,
        units: [],
      };
    });
    const saved = await executeCommand(input.caller, saveExpectedReceiptCommand(input.purchasing), {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId: input.supplierId,
      expectedArrivalDate: demoArrivalDate,
      supplierDocumentRef: `DN-${index + 1}`,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines,
    });
    await executeCommand(input.caller, submitExpectedReceiptCommand(input.purchasing), {
      commandId: uuidv7(),
      expectedReceiptId: saved.data.expectedReceiptId,
      expectedVersion: 1,
    });
    expectedReceiptIds.push(saved.data.expectedReceiptId);
  }
  return expectedReceiptIds;
}

function orderLineBody(
  itemIds: Readonly<Record<string, string>>,
  line: (typeof demoPurchaseOrders)[number]['lines'][number],
  lineId: string | undefined,
) {
  const itemId = itemIds[line.itemCode];
  const sample = demoItems.find((row) => row.code === line.itemCode);
  if (!itemId || !sample) {
    throw new Error(`Demo item ${line.itemCode} was not created.`);
  }
  return {
    lineId: lineId ?? null,
    itemId,
    variantId: null,
    orderedQuantity: { value: line.value, unit: sample.unitCode },
    expectedDate: demoArrivalDate,
    unitPrice: { amount: line.unitPrice, currency: demoCurrency, unit: sample.unitCode },
    note: null,
  };
}
