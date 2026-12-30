import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
  goodsReceiptWaitingCharge,
  purchaseOrder,
  purchaseOrderLine,
  supplierWaitingTerms,
} from '../../infra/schema';
import {
  expectedReceiptLineClosure,
  expectedReceiptLineProgress,
} from '../../infra/line-progress-schema';
import { goodsReceiptUnloadingEvent } from '../../infra/unloading-schema';
import {
  expectedReceiptUnit,
  expectedReceiptUnitAttribute,
} from '../../infra/declared-package-schema';
import { gatePass } from '../../infra/gate-pass-schema';

/** Who writes and where: the tenant's corporate user at one of its branches. */
export interface Writer {
  tenant: SeededTenant;
  branchId: string;
}

export interface DocumentChain {
  orderId: string;
  orderLineId: string;
  expectedReceiptId: string;
  expectedLineId: string;
  receiptId: string;
  receiptLineId: string;
  discrepancyId: string;
}

export function writerAt(tenant: SeededTenant, branchIndex: 0 | 1): Writer {
  const branch = tenant.branches[branchIndex];
  if (!branch) {
    throw new Error(`the fixture needs branch ${branchIndex}`);
  }
  return { tenant, branchId: branch.id };
}

export function stamp({ tenant, branchId }: Writer) {
  const actor = tenant.users.corporate.id;
  return { tenantId: tenant.id, branchId, createdBy: actor, updatedBy: actor };
}

export async function insertOrder(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof purchaseOrder.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(purchaseOrder).values({
    ...stamp(writer),
    id,
    supplierId: uuidv7(),
    orderDate: '2026-12-01',
    status: 'confirmed',
    ...overrides,
  });
  return id;
}

export async function insertOrderLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof purchaseOrderLine.$inferInsert> & { purchaseOrderId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(purchaseOrderLine).values({
    ...stamp(writer),
    id,
    lineNumber: 1,
    itemId: uuidv7(),
    orderedValue: '0.1',
    orderedUnit: 'EA',
    status: 'open',
    ...overrides,
  });
  return id;
}

export async function insertGoodsReceipt(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof goodsReceipt.$inferInsert> = {},
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  await tx.insert(goodsReceipt).values({
    ...stamp(writer),
    id,
    status: 'draft',
    businessDate: '2026-12-01',
    supplierId: uuidv7(),
    startedAt: new Date(),
    createdByName: 'Sample Clerk',
    lastSavedByName: 'Sample Clerk',
    lastSavedBy: writer.tenant.users.corporate.id,
    ...overrides,
  });
  return id;
}

export async function insertGoodsReceiptLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof goodsReceiptLine.$inferInsert> & {
    goodsReceiptId: string;
    purchaseOrderLineId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptLine).values({
    ...stamp(writer),
    id,
    lineNumber: 1,
    expectedValue: '1',
    openValue: '1',
    countedValue: '1',
    acceptedValue: '1',
    unit: 'EA',
    toLocationId: uuidv7(),
    ...overrides,
  });
  return id;
}

export async function insertDiscrepancy(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof goodsReceiptDiscrepancy.$inferInsert> & { goodsReceiptLineId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptDiscrepancy).values({
    ...stamp(writer),
    id,
    kind: 'short',
    quantityValue: '1',
    reasonCode: 'count_short',
    disposition: 'accept',
    ...overrides,
  });
  return id;
}

export async function insertUnloadingEvent(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof goodsReceiptUnloadingEvent.$inferInsert> & { goodsReceiptId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptUnloadingEvent).values({
    ...stamp(writer),
    id,
    action: 'start',
    at: new Date(),
    byId: writer.tenant.users.corporate.id,
    byName: 'Sample Clerk',
    ...overrides,
  });
  return id;
}

export async function insertExpectedReceipt(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceipt.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceipt).values({
    ...stamp(writer),
    id,
    status: 'submitted',
    submittedBy: 'buyer',
    supplierId: uuidv7(),
    expectedArrivalDate: '2026-12-02',
    supplierDocumentYear: '2026',
    ...overrides,
  });
  return id;
}

export async function insertExpectedLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptLine.$inferInsert> & {
    expectedReceiptId: string;
    purchaseOrderLineId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceiptLine).values({
    ...stamp(writer),
    id,
    quantityValue: '1',
    quantityUnit: 'EA',
    ...overrides,
  });
  return id;
}

export async function insertDeclaredPackage(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptUnit.$inferInsert> & {
    expectedReceiptId: string;
    expectedReceiptLineId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceiptUnit).values({
    ...stamp(writer),
    id,
    packageCode: `PKG-${id}`,
    label: `ROLL-${id}`,
    typeKey: 'roll',
    quantityValue: '1',
    quantityUnit: 'MTR',
    ...overrides,
  });
  return id;
}

export async function insertDeclaredAttribute(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptUnitAttribute.$inferInsert> & {
    expectedReceiptUnitId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceiptUnitAttribute).values({
    ...stamp(writer),
    id,
    attributeCode: 'shade',
    valueText: 'A12',
    source: 'supplier',
    ...overrides,
  });
  return id;
}

/** A rest closed on one line; the caller names the expected receipt and its line. */
export async function insertClosure(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptLineClosure.$inferInsert> & {
    expectedReceiptId: string;
    expectedReceiptLineId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceiptLineClosure).values({
    ...stamp(writer),
    id,
    quantityValue: '1',
    unit: 'EA',
    decision: 'claim',
    reasonCode: 'reason_a',
    neededApproval: false,
    closedOn: '2026-12-02',
    ...overrides,
  });
  return id;
}

/** Progress of a line that declares 86, of which 82 came and 4 are kept open. */
export async function insertLineProgress(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptLineProgress.$inferInsert> & {
    expectedReceiptId: string;
    expectedReceiptLineId: string;
  },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(expectedReceiptLineProgress).values({
    ...stamp(writer),
    id,
    declaredValue: '86',
    receivedValue: '82',
    closedValue: '0',
    stillExpectedValue: '4',
    unit: 'EA',
    keptOpenSince: '2026-12-02',
    ...overrides,
  });
  return id;
}

/** One row in each of the seven tables, parents first. */
export async function insertDocumentChain(tx: AppDatabase, writer: Writer): Promise<DocumentChain> {
  const orderId = await insertOrder(tx, writer);
  const orderLineId = await insertOrderLine(tx, writer, { purchaseOrderId: orderId });
  const expectedReceiptId = await insertExpectedReceipt(tx, writer);
  const expectedLineId = await insertExpectedLine(tx, writer, {
    expectedReceiptId,
    purchaseOrderLineId: orderLineId,
  });
  const receiptId = await insertGoodsReceipt(tx, writer, { expectedReceiptId });
  const receiptLineId = await insertGoodsReceiptLine(tx, writer, {
    goodsReceiptId: receiptId,
    purchaseOrderLineId: orderLineId,
  });
  const discrepancyId = await insertDiscrepancy(tx, writer, { goodsReceiptLineId: receiptLineId });
  return {
    orderId,
    orderLineId,
    expectedReceiptId,
    expectedLineId,
    receiptId,
    receiptLineId,
    discrepancyId,
  };
}

export async function insertWaitingTerms(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof supplierWaitingTerms.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  await tx.insert(supplierWaitingTerms).values({
    ...stamp(writer),
    id,
    supplierId: uuidv7(),
    freeMinutes: 120,
    rateAmount: '600.00',
    rateCurrency: 'BDT',
    ...overrides,
  });
  return id;
}

export async function insertWaitingCharge(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof goodsReceiptWaitingCharge.$inferInsert> & { goodsReceiptId: string },
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptWaitingCharge).values({
    ...stamp(writer),
    id,
    gateVisitId: uuidv7(),
    gateInAt: new Date('2026-12-07T08:00:00Z'),
    unloadingStartedAt: new Date('2026-12-07T10:30:00Z'),
    waitingSeconds: 9000,
    freeMinutes: 120,
    chargeableMinutes: 30,
    rateAmount: '600.00',
    rateCurrency: 'BDT',
    amountAmount: '300.00',
    amountCurrency: 'BDT',
    ...overrides,
  });
  return id;
}

export const PASS_CODE_A = 'gp-0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2b';

/** A gate pass for an expected receipt; with none given, one is inserted. Number and pass code are the samples unless overridden. */
export async function insertPass(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof gatePass.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  const actor = writer.tenant.users.corporate.id;
  await tx.insert(gatePass).values({
    ...stamp(writer),
    id,
    expectedReceiptId: overrides.expectedReceiptId ?? (await insertExpectedReceipt(tx, writer)),
    number: 'GP-00001',
    passCode: PASS_CODE_A,
    vehicleRef: 'VEH-0001',
    driverName: 'Sample Driver',
    issuedByKind: 'buyer',
    issuedById: actor,
    issuedByName: 'Sample Buyer',
    issuedAt: new Date(),
    ...overrides,
  });
  return id;
}
