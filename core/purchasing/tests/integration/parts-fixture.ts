import { keepOpenDisposition } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { insertPallet, insertReceivedUnit } from '../../infra/received-unit-repository';
import type { goodsReceipt } from '../../infra/schema';
import {
  insertDiscrepancy,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  writerAt,
  type Writer,
} from './purchasing-fixtures';

const database = useTestDatabase();

/** The seeded tenant at this index, for the line progress specs. */
export function tenantAt(index: number): SeededTenant {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`the line progress specs need seeded tenant ${index}`);
  }
  return tenant;
}

/** Runs work as the corporate user of the tenant. */
export function inTenant<T>(
  tenant: SeededTenant,
  work: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

/** A submitted expected receipt with one line per declared quantity. */
export function receiptWithLines(
  tenant: SeededTenant,
  declared: readonly string[],
): Promise<ExpectedReceiptWithLines> {
  return inTenant(tenant, (tx) =>
    insertExpectedReceiptWithLines(tx, writerAt(tenant, 0), { supplierId: uuidv7(), declared }),
  );
}

/** Writes one goods receipt of the expected receipt, confirmed unless the part says otherwise. */
export function partOf(tenant: SeededTenant, part: NewPart): Promise<string> {
  return inTenant(tenant, (tx) => insertPart(tx, writerAt(tenant, 0), part));
}

/** Empties the worker database between cases. */
export function resetPartsDatabase(): Promise<void> {
  return database.reset();
}

interface ExpectedReceiptLineRef {
  orderLineId: string;
  expectedLineId: string;
}

export interface ExpectedReceiptWithLines {
  id: string;
  branchId: string;
  supplierId: string;
  lines: ExpectedReceiptLineRef[];
}

/** A submitted expected receipt with one line per declared quantity, each against its own order line. */
export async function insertExpectedReceiptWithLines(
  tx: AppDatabase,
  writer: Writer,
  expected: { supplierId: string; declared: readonly string[]; itemId?: string },
): Promise<ExpectedReceiptWithLines> {
  const { supplierId, declared, itemId } = expected;
  const id = await insertExpectedReceipt(tx, writer, { supplierId });
  const purchaseOrderId = await insertOrder(tx, writer, { supplierId });
  const lines: ExpectedReceiptLineRef[] = [];
  for (const [index, quantityValue] of declared.entries()) {
    const orderLineId = await insertOrderLine(tx, writer, {
      purchaseOrderId,
      lineNumber: index + 1,
      orderedValue: quantityValue,
      ...(itemId ? { itemId } : {}),
    });
    const expectedLineId = await insertExpectedLine(tx, writer, {
      expectedReceiptId: id,
      purchaseOrderLineId: orderLineId,
      quantityValue,
    });
    lines.push({ orderLineId, expectedLineId });
  }
  return { id, branchId: writer.branchId, supplierId, lines };
}

interface PartLine {
  line: ExpectedReceiptLineRef | undefined;
  counted: string;
  /** A short of this quantity that is kept open. */
  keptOpen?: string;
  /** A short of this quantity that is claimed. */
  claimed?: string;
}

export type NewPart = Partial<typeof goodsReceipt.$inferInsert> & {
  expected: Omit<ExpectedReceiptWithLines, 'branchId'>;
  lines: readonly PartLine[];
};

/** A goods receipt of the expected receipt, confirmed unless the overrides say otherwise, written straight to its tables. */
export async function insertPart(tx: AppDatabase, writer: Writer, part: NewPart): Promise<string> {
  const { expected, lines, ...overrides } = part;
  const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
    supplierId: expected.supplierId,
    expectedReceiptId: expected.id,
    status: 'confirmed',
    confirmedAt: new Date('2026-12-02T10:00:00.000Z'),
    confirmedOn: '2026-12-02',
    ...overrides,
  });
  for (const [index, { line, counted, keptOpen, claimed }] of lines.entries()) {
    if (!line) {
      throw new Error(`Line ${index + 1} of the part names no line of the expected receipt.`);
    }
    const goodsReceiptLineId = await insertGoodsReceiptLine(tx, writer, {
      goodsReceiptId,
      purchaseOrderLineId: line.orderLineId,
      lineNumber: index + 1,
      countedValue: counted,
      acceptedValue: counted,
    });
    if (keptOpen !== undefined) {
      await insertDiscrepancy(tx, writer, {
        goodsReceiptLineId,
        quantityValue: keptOpen,
        disposition: keepOpenDisposition,
      });
    }
    if (claimed !== undefined) {
      await insertDiscrepancy(tx, writer, {
        goodsReceiptLineId,
        quantityValue: claimed,
        disposition: 'claim',
      });
    }
  }
  return goodsReceiptId;
}

/** Puts these declared packages on one pallet of the goods receipt, as a scan does. */
export async function receivePackages(
  tx: AppDatabase,
  writer: Writer,
  received: { goodsReceiptId: string; packageIds: readonly (string | undefined)[] },
): Promise<void> {
  const goodsReceipt = { id: received.goodsReceiptId, branchId: writer.branchId };
  const by = { id: writer.tenant.users.corporate.id, name: 'Sample Clerk' };
  const stamp = { tenantId: writer.tenant.id, actorId: by.id, at: new Date(), version: 1 };
  const pallet = { code: 'PAL-1', typeKey: 'pallet' };
  const goodsReceiptPalletId = await insertPallet(tx, { goodsReceipt, ...pallet, by, stamp });
  for (const [index, packageId] of received.packageIds.entries()) {
    await insertReceivedUnit(tx, {
      goodsReceipt,
      expectedReceiptUnitId: packageId ?? '',
      goodsReceiptPalletId,
      code: `UNIT-${index}`,
      typeKey: 'roll',
      quantity: { value: '10', unit: 'MTR' },
      attributes: [],
      by,
      stamp,
    });
  }
}
