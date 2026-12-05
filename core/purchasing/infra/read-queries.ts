import {
  and,
  asc,
  count,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  lt,
  lte,
  max,
  ne,
  notExists,
  or,
} from 'drizzle-orm';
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
  /** Any of these stages; the caller never passes an empty list. */
  stages?: readonly InboundStage[] | undefined;
  /** Matches the receipt number, a purchase order number or the supplier document, ignoring case. */
  search?: string | undefined;
  arrivalFrom?: string | undefined;
  arrivalTo?: string | undefined;
  /** Exclusive: receipts expected before this date. */
  arrivalBefore?: string | undefined;
}

export interface BoardPage extends BoardFilter {
  afterId?: string | undefined;
  limit: number;
}

const LIKE_SPECIALS = /[\\%_]/g;

/** The text as a contains-pattern, with the characters LIKE treats as special taken literally. */
function containsPattern(text: string): string {
  return `%${text.replace(LIKE_SPECIALS, '\\$&')}%`;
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

/** A purchase order number on any line of the expected receipt (inside a subquery). */
function orderNumberMatches(tx: AppDatabase, pattern: string) {
  return tx
    .select({ id: expectedReceiptLine.id })
    .from(expectedReceiptLine)
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.id, expectedReceiptLine.purchaseOrderLineId))
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(
      and(
        eq(expectedReceiptLine.expectedReceiptId, expectedReceipt.id),
        ilike(purchaseOrder.number, pattern),
      ),
    );
}

function searchCondition(tx: AppDatabase, text: string): SQL | undefined {
  const pattern = containsPattern(text);
  return or(
    ilike(expectedReceipt.number, pattern),
    ilike(expectedReceipt.supplierDocumentRef, pattern),
    exists(orderNumberMatches(tx, pattern)),
  );
}

/** Submitted or received expected receipts that fit the filter. */
function boardConditions(tx: AppDatabase, filter: BoardFilter): SQL | undefined {
  return and(
    inArray(expectedReceipt.status, ['submitted', 'received']),
    filter.supplierId ? eq(expectedReceipt.supplierId, filter.supplierId) : undefined,
    filter.arrivalFrom ? gte(expectedReceipt.expectedArrivalDate, filter.arrivalFrom) : undefined,
    filter.arrivalTo ? lte(expectedReceipt.expectedArrivalDate, filter.arrivalTo) : undefined,
    filter.arrivalBefore
      ? lt(expectedReceipt.expectedArrivalDate, filter.arrivalBefore)
      : undefined,
    filter.stages ? or(...filter.stages.map((stage) => stageCondition(tx, stage))) : undefined,
    filter.search ? searchCondition(tx, filter.search) : undefined,
  );
}

/** The matching expected receipts, in id order, after the cursor. */
export function pageBoardReceipts(tx: AppDatabase, page: BoardPage) {
  return tx
    .select()
    .from(expectedReceipt)
    .where(
      and(
        boardConditions(tx, page),
        page.afterId ? gt(expectedReceipt.id, page.afterId) : undefined,
      ),
    )
    .orderBy(asc(expectedReceipt.id))
    .limit(page.limit);
}

/** How many expected receipts fit the filter. */
export async function countBoardReceipts(tx: AppDatabase, filter: BoardFilter): Promise<number> {
  const [row] = await tx
    .select({ receipts: count() })
    .from(expectedReceipt)
    .where(boardConditions(tx, filter));
  return row?.receipts ?? 0;
}

/** Numbers of the purchase orders on each expected receipt's lines, in line order, in one query. */
export async function findPurchaseOrderNumbers(
  tx: AppDatabase,
  receiptIds: readonly string[],
): Promise<Map<string, string[]>> {
  const rows = await tx
    .select({
      receiptId: expectedReceiptLine.expectedReceiptId,
      orderNumber: purchaseOrder.number,
    })
    .from(expectedReceiptLine)
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.id, expectedReceiptLine.purchaseOrderLineId))
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(inArray(expectedReceiptLine.expectedReceiptId, [...receiptIds]))
    .orderBy(asc(expectedReceiptLine.id));
  const numbers = new Map<string, string[]>();
  for (const { receiptId, orderNumber } of rows) {
    const known = numbers.get(receiptId) ?? [];
    if (orderNumber !== null && !known.includes(orderNumber)) {
      known.push(orderNumber);
    }
    numbers.set(receiptId, known);
  }
  return numbers;
}

/** The start of the newest goods receipt that is not discarded, by expected receipt, in one query. */
export async function findReceivingStarts(
  tx: AppDatabase,
  receiptIds: readonly string[],
): Promise<Map<string, Date>> {
  const rows = await tx
    .select({ receiptId: goodsReceipt.expectedReceiptId, startedAt: max(goodsReceipt.startedAt) })
    .from(goodsReceipt)
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...receiptIds]),
        ne(goodsReceipt.status, 'discarded'),
      ),
    )
    .groupBy(goodsReceipt.expectedReceiptId);
  const starts = new Map<string, Date>();
  for (const { receiptId, startedAt } of rows) {
    if (receiptId !== null && startedAt !== null) {
      starts.set(receiptId, startedAt);
    }
  }
  return starts;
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
