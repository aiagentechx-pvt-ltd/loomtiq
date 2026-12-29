import { uuidv7 } from '@loomtiq/db';
import { saveDockDoorCommand } from '@loomtiq/gate';
import { saveSeries } from '@loomtiq/numbering';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
  saveSupplierWaitingTermsCommand,
  submitExpectedReceiptCommand,
  type DatedCommandOptions,
  type PurchasingCommandOptions,
} from '@loomtiq/purchasing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { plainDateIn } from '../business-date';
import {
  demoBranch,
  demoCurrency,
  demoItems,
  demoOpenPurchaseOrder,
  demoPurchaseOrders,
  demoWaitingTerms,
} from './seed-data';
import type { SeedActor } from './seed-context';
import { demoDockDoors } from './seed-gate-data';
import { quantityOf } from './seed-issue';
import type { demoReceivedRollOrder, demoSampledRollOrder } from './seed-roll-data';

/** An order whose rolls the seed receives itself. */
export type ReceivedRollOrder = typeof demoReceivedRollOrder | typeof demoSampledRollOrder;
type AnnouncedOrder = (typeof demoPurchaseOrders)[number] | ReceivedRollOrder;
type DemoOrder = AnnouncedOrder | typeof demoOpenPurchaseOrder;

/** Today's business date at the demo branch, from an instant (rule 4). */
export function demoBusinessDate(now: Date): string {
  return plainDateIn(demoBranch.timeZone, now);
}

/** The dates of one demo order, counted from the business date the seed was run on. */
export function demoDatesOf(
  order: DemoOrder,
  today: string,
): { orderDate: string; arrivalDate: string } {
  return {
    orderDate: addDaysToBusinessDate(today, -order.orderDaysBeforeToday),
    arrivalDate: addDaysToBusinessDate(today, order.arrivalDaysFromToday),
  };
}

export function supplierOf(
  supplierIds: Readonly<Record<string, string>>,
  order: DemoOrder,
): string {
  const supplierId = supplierIds[order.supplierCode];
  if (!supplierId) {
    throw new Error(`Demo supplier ${order.supplierCode} was not created.`);
  }
  return supplierId;
}

export async function seedNumberSeries(input: {
  readonly actor: SeedActor;
  readonly companyId: string;
  readonly series: readonly { readonly documentType: string; readonly template: string }[];
}): Promise<void> {
  await withScopedTransaction(
    input.actor.db,
    input.actor.auth,
    input.actor.resolver,
    async (tx) => {
      for (const series of input.series) {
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

export interface DocumentSeedInput {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly companyId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly supplierIds: Readonly<Record<string, string>>;
  readonly today: string;
}

/** The seed runs outside a signed-in request, so it gives purchasing its own business date. */
export function demoPurchasingOptions(input: DocumentSeedInput): DatedCommandOptions {
  return {
    branchId: input.branchId,
    companyId: input.companyId,
    ports: input.ports.purchasing,
    granted: input.actor.granted,
    businessDate: input.today,
  };
}

export async function seedOrdersAndReceipts(
  input: DocumentSeedInput,
): Promise<{ purchaseOrderIds: string[]; expectedReceiptIds: string[] }> {
  const purchasing = demoPurchasingOptions(input);
  await saveDemoWaitingTerms({
    caller: input.caller,
    purchasing,
    supplierIds: input.supplierIds,
    today: input.today,
  });
  await saveDemoDockDoors(input);
  const placed: PlacedOrder[] = [];
  for (const order of demoPurchaseOrders) {
    placed.push(await placeConfirmedOrder({ ...input, purchasing, order }));
  }
  const expectedReceiptIds = await submitReceiptsForOrders({
    caller: input.caller,
    purchasing,
    supplierIds: input.supplierIds,
    today: input.today,
    placed,
  });
  const open = await placeConfirmedOrder({ ...input, purchasing, order: demoOpenPurchaseOrder });
  return {
    purchaseOrderIds: [...placed, open].map((row) => row.purchaseOrderId),
    expectedReceiptIds,
  };
}

async function saveDemoWaitingTerms(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly supplierIds: Readonly<Record<string, string>>;
  readonly today: string;
}): Promise<void> {
  const supplierId = input.supplierIds[demoWaitingTerms.supplierCode];
  if (!supplierId) {
    throw new Error(`Demo supplier ${demoWaitingTerms.supplierCode} was not created.`);
  }
  await executeCommand(input.caller, saveSupplierWaitingTermsCommand(input.purchasing), {
    commandId: uuidv7(),
    businessDate: input.today,
    supplierId,
    expectedVersion: null,
    freeMinutes: demoWaitingTerms.freeMinutes,
    ratePerHour: demoWaitingTerms.ratePerHour,
  });
}

async function saveDemoDockDoors(input: DocumentSeedInput): Promise<void> {
  const command = saveDockDoorCommand({ branchId: input.branchId, ports: input.ports.gate });
  for (const door of demoDockDoors) {
    await executeCommand(input.caller, command, {
      commandId: uuidv7(),
      businessDate: input.today,
      expectedVersion: null,
      ...door,
      status: 'active',
    });
  }
}

export type PlacedOrder = { purchaseOrderId: string; lineIds: string[] };

export async function placeConfirmedOrder(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly supplierIds: Readonly<Record<string, string>>;
  readonly today: string;
  readonly order: DemoOrder;
}): Promise<PlacedOrder> {
  const { order } = input;
  const dates = demoDatesOf(order, input.today);
  const lineIds = order.lines.map(() => uuidv7());
  const lines = order.lines.map((line, index) =>
    orderLineBody({
      itemIds: input.itemIds,
      line,
      lineId: lineIds[index],
      expectedDate: dates.arrivalDate,
    }),
  );
  const saved = await executeCommand(input.caller, savePurchaseOrderCommand(input.purchasing), {
    commandId: uuidv7(),
    purchaseOrderId: null,
    expectedVersion: null,
    supplierId: supplierOf(input.supplierIds, order),
    orderDate: dates.orderDate,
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
  return { purchaseOrderId: saved.data.purchaseOrderId, lineIds };
}

async function submitReceiptsForOrders(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly supplierIds: Readonly<Record<string, string>>;
  readonly today: string;
  readonly placed: PlacedOrder[];
}): Promise<string[]> {
  const expectedReceiptIds: string[] = [];
  for (let index = 0; index < demoPurchaseOrders.length; index += 1) {
    const order = demoPurchaseOrders[index];
    const placed = input.placed[index];
    if (!order || !placed) {
      throw new Error('Purchase order lines were not stored.');
    }
    const supplierDocumentRef = `DN-${index + 1}`;
    expectedReceiptIds.push(
      await announceDelivery({ ...input, order, placed, supplierDocumentRef }),
    );
  }
  return expectedReceiptIds;
}

export function orderLineIdOf(placed: PlacedOrder, lineIndex: number): string {
  const lineId = placed.lineIds[lineIndex];
  if (!lineId) {
    throw new Error(`Demo order ${placed.purchaseOrderId} has no line ${lineIndex + 1}.`);
  }
  return lineId;
}

/** Saves and submits the expected receipt of one placed order; returns its id. */
export async function announceDelivery(input: {
  readonly caller: WriteCaller;
  readonly purchasing: PurchasingCommandOptions;
  readonly supplierIds: Readonly<Record<string, string>>;
  readonly today: string;
  readonly order: AnnouncedOrder;
  readonly placed: PlacedOrder;
  readonly supplierDocumentRef: string;
}): Promise<string> {
  const { order, placed } = input;
  const lines = order.lines.map((line, lineIndex) => ({
    purchaseOrderLineId: orderLineIdOf(placed, lineIndex),
    quantity: quantityOf(line.itemCode, line.value),
    supplierLotCode: 'supplierLotCode' in line ? line.supplierLotCode : null,
    units: declaredPackagesOf(line),
  }));
  const saved = await executeCommand(input.caller, saveExpectedReceiptCommand(input.purchasing), {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: supplierOf(input.supplierIds, order),
    expectedArrivalDate: demoDatesOf(order, input.today).arrivalDate,
    supplierDocumentRef: input.supplierDocumentRef,
    vehicleRef: order.vehicleRef,
    replaces: null,
    source: null,
    lines,
  });
  await executeCommand(input.caller, submitExpectedReceiptCommand(input.purchasing), {
    commandId: uuidv7(),
    expectedReceiptId: saved.data.expectedReceiptId,
    expectedVersion: 1,
  });
  return saved.data.expectedReceiptId;
}

/** The packages the supplier declares on a line, one per label, each holding the same quantity. */
export function declaredPackagesOf(line: AnnouncedOrder['lines'][number]) {
  if (!('packages' in line)) {
    return [];
  }
  const { labels, typeKey, value, attributes } = line.packages;
  const lotCode = 'lotCode' in line.packages ? line.packages.lotCode : null;
  return labels.map((label) => ({
    label,
    typeKey,
    lotCode,
    quantity: quantityOf(line.itemCode, value),
    attributes: [...attributes],
  }));
}

function orderLineBody(input: {
  readonly itemIds: Readonly<Record<string, string>>;
  readonly line: DemoOrder['lines'][number];
  readonly lineId: string | undefined;
  readonly expectedDate: string;
}) {
  const { itemIds, line, lineId, expectedDate } = input;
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
    expectedDate,
    unitPrice: { amount: line.unitPrice, currency: demoCurrency, unit: sample.unitCode },
    note: null,
  };
}
