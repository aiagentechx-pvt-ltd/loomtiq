import { and, asc, count, eq, exists, gt, gte, inArray, lte, ne, notExists } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { inboundStages } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  purchaseOrder,
  purchaseOrderLine,
} from './schema';

type InboundStage = (typeof inboundStages)[number];

export interface BoardFilter {
  supplierId?: string | undefined;
  stage?: InboundStage | undefined;
  arrivalFrom?: string | undefined;
  arrivalTo?: string | undefined;
  afterId?: string | undefined;
  limit: number;
}

/** The expected receipt's goods receipts with one of these statuses (inside a subquery). */
function receiptsOf(tx: AppDatabase, condition: SQL | undefined) {
  return tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(and(eq(goodsReceipt.expectedReceiptId, expectedReceipt.id), condition));
}

/** Confirmed wins over draft; a receipt with only discarded goods receipts is still expected. */
function stageCondition(tx: AppDatabase, stage: InboundStage): SQL | undefined {
  const confirmed = receiptsOf(tx, eq(goodsReceipt.status, 'confirmed'));
  switch (stage) {
    case 'expected':
      return notExists(receiptsOf(tx, ne(goodsReceipt.status, 'discarded')));
    case 'unloading':
      return and(exists(receiptsOf(tx, eq(goodsReceipt.status, 'draft'))), notExists(confirmed));
    case 'confirmed':
      return exists(confirmed);
    case 'in_review':
      // Unused in the demo slice: no goods receipt is ever in review, so nothing matches.
      return and(eq(expectedReceipt.status, 'submitted'), eq(expectedReceipt.status, 'received'));
  }
}

/** Submitted or received expected receipts, in id order, after the cursor. */
export function pageBoardReceipts(tx: AppDatabase, filter: BoardFilter) {
  return tx
    .select()
    .from(expectedReceipt)
    .where(
      and(
        inArray(expectedReceipt.status, ['submitted', 'received']),
        filter.supplierId ? eq(expectedReceipt.supplierId, filter.supplierId) : undefined,
        filter.arrivalFrom
          ? gte(expectedReceipt.expectedArrivalDate, filter.arrivalFrom)
          : undefined,
        filter.arrivalTo ? lte(expectedReceipt.expectedArrivalDate, filter.arrivalTo) : undefined,
        filter.afterId ? gt(expectedReceipt.id, filter.afterId) : undefined,
        filter.stage ? stageCondition(tx, filter.stage) : undefined,
      ),
    )
    .orderBy(asc(expectedReceipt.id))
    .limit(filter.limit);
}

/** Line counts by expected receipt, in one query. */
export async function countExpectedLines(
  tx: AppDatabase,
  receiptIds: readonly string[],
): Promise<Map<string, number>> {
  const rows = await tx
    .select({ receiptId: expectedReceiptLine.expectedReceiptId, lines: count() })
    .from(expectedReceiptLine)
    .where(inArray(expectedReceiptLine.expectedReceiptId, [...receiptIds]))
    .groupBy(expectedReceiptLine.expectedReceiptId);
  return new Map(rows.map((row) => [row.receiptId, row.lines]));
}

/** Goods receipts that are not discarded, for the expected receipts on a page. */
export function findLiveReceiptsOf(tx: AppDatabase, expectedReceiptIds: readonly string[]) {
  return tx
    .select({
      id: goodsReceipt.id,
      number: goodsReceipt.number,
      status: goodsReceipt.status,
      expectedReceiptId: goodsReceipt.expectedReceiptId,
    })
    .from(goodsReceipt)
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...expectedReceiptIds]),
        ne(goodsReceipt.status, 'discarded'),
      ),
    );
}

export async function findOrderHeader(tx: AppDatabase, id: string) {
  const rows = await tx.select().from(purchaseOrder).where(eq(purchaseOrder.id, id)).limit(1);
  return rows[0] ?? null;
}

export function findLinesOfOrder(tx: AppDatabase, orderId: string) {
  return tx
    .select()
    .from(purchaseOrderLine)
    .where(eq(purchaseOrderLine.purchaseOrderId, orderId))
    .orderBy(asc(purchaseOrderLine.lineNumber));
}

export async function findExpectedHeader(tx: AppDatabase, id: string) {
  const rows = await tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

export function findLinesOfExpected(tx: AppDatabase, receiptId: string) {
  return tx
    .select()
    .from(expectedReceiptLine)
    .where(eq(expectedReceiptLine.expectedReceiptId, receiptId));
}

export async function findReceiptHeader(tx: AppDatabase, id: string) {
  const rows = await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Item and order number of order lines, by line id. */
export function findOrderLineHeads(tx: AppDatabase, lineIds: readonly string[]) {
  return tx
    .select({
      id: purchaseOrderLine.id,
      itemId: purchaseOrderLine.itemId,
      orderId: purchaseOrder.id,
      orderNumber: purchaseOrder.number,
    })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(inArray(purchaseOrderLine.id, [...lineIds]));
}
