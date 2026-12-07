import { and, eq, inArray, notExists, sum } from 'drizzle-orm';
import type { expectedReceiptStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { expectedReceipt, expectedReceiptLine, goodsReceipt } from './schema';

export type ExpectedReceiptStatus = (typeof expectedReceiptStatuses)[number];

export interface ExpectedReceiptRecord {
  id: string;
  status: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export interface ExpectedReceiptSummary {
  id: string;
  /** Null while the receipt is a draft. */
  number: string | null;
  supplierId: string;
  status: string;
  branchId: string;
}

export interface NewExpectedReceipt {
  id: string;
  branchId: string;
  supplierId: string;
  expectedArrivalDate: string;
  supplierDocumentRef: string | null;
  vehicleRef: string | null;
  replaces: string | null;
}

export interface NewExpectedReceiptLine {
  id: string;
  purchaseOrderLineId: string;
  quantityValue: string;
  quantityUnit: string;
  supplierLotCode: string | null;
}

export async function insertExpectedReceipt(
  tx: AppDatabase,
  input: {
    receipt: NewExpectedReceipt;
    lines: readonly NewExpectedReceiptLine[];
    stamp: WriteStamp;
  },
): Promise<void> {
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await tx.insert(expectedReceipt).values({
    ...stamp,
    ...input.receipt,
    status: 'draft',
    submittedBy: 'buyer',
  });
  await tx.insert(expectedReceiptLine).values(
    input.lines.map((line) => ({
      ...stamp,
      ...line,
      branchId: input.receipt.branchId,
      expectedReceiptId: input.receipt.id,
    })),
  );
}

export async function findExpectedReceipt(
  tx: AppDatabase,
  id: string,
): Promise<ExpectedReceiptRecord | null> {
  const rows = await tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Reads the receipt and holds its row until the transaction ends, so a void and a goods receipt draft cannot overlap. */
export async function findExpectedReceiptForUpdate(
  tx: AppDatabase,
  id: string,
): Promise<ExpectedReceiptRecord | null> {
  const rows = await tx
    .select()
    .from(expectedReceipt)
    .where(eq(expectedReceipt.id, id))
    .limit(1)
    .for('update');
  return rows[0] ?? null;
}

/** Moves the receipt to a status, only if the stored version is still the one read. */
async function changeExpectedReceiptRow(
  tx: AppDatabase,
  input: {
    current: { id: string; version: number };
    change: { status: ExpectedReceiptStatus; number?: string };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(expectedReceipt)
    .set({
      ...input.change,
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(
        eq(expectedReceipt.id, input.current.id),
        eq(expectedReceipt.version, input.current.version),
      ),
    )
    .returning({ id: expectedReceipt.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Sets the number and submits the receipt, only if the stored version is still the one read. */
export function submitExpectedReceiptRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; number: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const { number, ...rest } = input;
  return changeExpectedReceiptRow(tx, { ...rest, change: { status: 'submitted', number } });
}

/** Sets the status to voided, only if the stored version is still the one read. */
export function voidExpectedReceiptRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  return changeExpectedReceiptRow(tx, { ...input, change: { status: 'voided' } });
}

/** What a submitted expected receipt declared, by purchase order line. */
export async function findExpectedQuantities(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      purchaseOrderLineId: expectedReceiptLine.purchaseOrderLineId,
      quantityValue: expectedReceiptLine.quantityValue,
    })
    .from(expectedReceiptLine)
    .where(eq(expectedReceiptLine.expectedReceiptId, expectedReceiptId));
  return new Map(rows.map((row) => [row.purchaseOrderLineId, row.quantityValue]));
}

/** The expected receipts with these ids that the caller's scope shows, in one query. */
export function findExpectedReceiptsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ExpectedReceiptSummary[]> {
  return tx
    .select({
      id: expectedReceipt.id,
      number: expectedReceipt.number,
      supplierId: expectedReceipt.supplierId,
      status: expectedReceipt.status,
      branchId: expectedReceipt.branchId,
    })
    .from(expectedReceipt)
    .where(inArray(expectedReceipt.id, [...ids]));
}

/**
 * What live expected receipts declare for each of these order lines, in one query. Live means draft
 * or submitted with no confirmed goods receipt: a confirmed one counts through what it received.
 */
export async function sumLiveDeclaredByOrderLine(
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      orderLineId: expectedReceiptLine.purchaseOrderLineId,
      declared: sum(expectedReceiptLine.quantityValue),
    })
    .from(expectedReceiptLine)
    .innerJoin(expectedReceipt, eq(expectedReceipt.id, expectedReceiptLine.expectedReceiptId))
    .where(
      and(
        inArray(expectedReceiptLine.purchaseOrderLineId, [...orderLineIds]),
        inArray(expectedReceipt.status, ['draft', 'submitted']),
        notExists(
          tx
            .select({ id: goodsReceipt.id })
            .from(goodsReceipt)
            .where(
              and(
                eq(goodsReceipt.expectedReceiptId, expectedReceipt.id),
                eq(goodsReceipt.status, 'confirmed'),
              ),
            ),
        ),
      ),
    )
    .groupBy(expectedReceiptLine.purchaseOrderLineId);
  return new Map(rows.map((row) => [row.orderLineId, row.declared ?? '0']));
}
