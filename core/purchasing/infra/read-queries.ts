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
  ne,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { inboundStages, type InboundStage } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import { expectedReceiptUnit } from './declared-package-schema';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
  purchaseOrder,
  purchaseOrderLine,
} from './schema';
import { newestDraftHasDiscrepancy, stageCondition, stillUnloading } from './read-stage-queries';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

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
export function containsPattern(text: string): string {
  return `%${text.replace(LIKE_SPECIALS, '\\$&')}%`;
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

export interface TileBounds {
  today: BoardFilter;
  overdue: BoardFilter;
  nextSevenDays: BoardFilter;
}

export interface BoardTiles {
  expectedToday: number;
  overdue: number;
  unloading: number;
  openGoodsReceipts: number;
  openWithDiscrepancies: number;
  activeTotal: number;
  nextSevenDaysTotal: number;
}

const ACTIVE_STAGES = inboundStages.filter((stage) => stage !== 'confirmed');
const LIVE_DRAFT_STAGES = ['unloading', 'in_review'] as const;

/**
 * The inbound tile counts, in one statement. Each uses the same conditions as the board, so the
 * two totals equal the row counts of the Active and Next 7 days tabs with no search or filter.
 */
export async function countBoardTiles(tx: AppDatabase, bounds: TileBounds): Promise<BoardTiles> {
  const tile = (filter: BoardFilter, extra?: SQL) =>
    sql<number>`count(*) filter (where ${and(boardConditions(tx, filter), extra)})`.mapWith(Number);
  const liveDrafts = { stages: LIVE_DRAFT_STAGES };
  const [row] = await tx
    .select({
      expectedToday: tile({ stages: ['expected'], ...bounds.today }),
      overdue: tile({ stages: ['expected'], ...bounds.overdue }),
      unloading: tile({ stages: ['unloading'] }),
      openGoodsReceipts: tile(liveDrafts),
      openWithDiscrepancies: tile(liveDrafts, newestDraftHasDiscrepancy(tx)),
      activeTotal: tile({ stages: ACTIVE_STAGES }),
      nextSevenDaysTotal: tile({ stages: ACTIVE_STAGES, ...bounds.nextSevenDays }),
    })
    .from(expectedReceipt);
  return (
    row ?? {
      expectedToday: 0,
      overdue: 0,
      unloading: 0,
      openGoodsReceipts: 0,
      openWithDiscrepancies: 0,
      activeTotal: 0,
      nextSevenDaysTotal: 0,
    }
  );
}

/**
 * When each goods receipt still unloading started: the newest draft of each such expected receipt,
 * in one query. It tests the joined draft itself instead of adding the unloading stage, which looks
 * the same draft up again: that nested search took over 15 seconds for 50 receipts on a bad plan.
 */
export async function findUnloadingStarts(tx: AppDatabase): Promise<Date[]> {
  const rows = await tx
    .select({ startedAt: goodsReceipt.startedAt })
    .from(expectedReceipt)
    .innerJoin(goodsReceipt, eq(goodsReceipt.expectedReceiptId, expectedReceipt.id))
    .where(and(boardConditions(tx, {}), stillUnloading(tx)));
  return rows.map((row) => row.startedAt);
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

/** Declared packages counted by type for each expected receipt, in one query. */
export async function countDeclaredPackagesByType(
  tx: AppDatabase,
  receiptIds: readonly string[],
): Promise<Map<string, { typeKey: string; count: number }[]>> {
  if (receiptIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      receiptId: expectedReceiptUnit.expectedReceiptId,
      typeKey: expectedReceiptUnit.typeKey,
      packages: count(),
    })
    .from(expectedReceiptUnit)
    .where(inArray(expectedReceiptUnit.expectedReceiptId, [...receiptIds]))
    .groupBy(expectedReceiptUnit.expectedReceiptId, expectedReceiptUnit.typeKey)
    .orderBy(asc(expectedReceiptUnit.expectedReceiptId), asc(expectedReceiptUnit.typeKey));
  const counts = new Map<string, { typeKey: string; count: number }[]>();
  for (const row of rows) {
    const known = counts.get(row.receiptId) ?? [];
    known.push({ typeKey: row.typeKey, count: row.packages });
    counts.set(row.receiptId, known);
  }
  return counts;
}

/**
 * The goods receipts of these expected receipts that are not discarded, each with when its unloading was
 * completed (null until then). The join adds at most one row: complete is the timer's last move.
 */
export function findLiveReceiptsOf(tx: AppDatabase, expectedReceiptIds: readonly string[]) {
  return tx
    .select({
      id: goodsReceipt.id,
      number: goodsReceipt.number,
      status: goodsReceipt.status,
      expectedReceiptId: goodsReceipt.expectedReceiptId,
      startedAt: goodsReceipt.startedAt,
      confirmedAt: goodsReceipt.confirmedAt,
      unloadingCompletedAt: goodsReceiptUnloadingEvent.at,
    })
    .from(goodsReceipt)
    .leftJoin(
      goodsReceiptUnloadingEvent,
      and(
        eq(goodsReceiptUnloadingEvent.goodsReceiptId, goodsReceipt.id),
        eq(goodsReceiptUnloadingEvent.action, 'complete'),
      ),
    )
    .where(
      and(
        inArray(goodsReceipt.expectedReceiptId, [...expectedReceiptIds]),
        ne(goodsReceipt.status, 'discarded'),
      ),
    );
}

/** Discrepancies recorded on each of these goods receipts, in one grouped query. */
export async function countDiscrepanciesByReceipt(
  tx: AppDatabase,
  goodsReceiptIds: readonly string[],
): Promise<Map<string, number>> {
  if (goodsReceiptIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ goodsReceiptId: goodsReceiptLine.goodsReceiptId, discrepancies: count() })
    .from(goodsReceiptDiscrepancy)
    .innerJoin(
      goodsReceiptLine,
      eq(goodsReceiptLine.id, goodsReceiptDiscrepancy.goodsReceiptLineId),
    )
    .where(inArray(goodsReceiptLine.goodsReceiptId, [...goodsReceiptIds]))
    .groupBy(goodsReceiptLine.goodsReceiptId);
  return new Map(rows.map((row) => [row.goodsReceiptId, row.discrepancies]));
}

interface PurchaseOrderListPage {
  search?: string | undefined;
  supplierId?: string | undefined;
  status?: string | undefined;
  afterId?: string | undefined;
  limit: number;
}

/** Matches the order number or the external id, ignoring case. */
function orderSearchCondition(text: string): SQL | undefined {
  const pattern = containsPattern(text);
  return or(ilike(purchaseOrder.number, pattern), ilike(purchaseOrder.sourceExternalId, pattern));
}

function orderListConditions(page: PurchaseOrderListPage): SQL | undefined {
  return and(
    page.supplierId ? eq(purchaseOrder.supplierId, page.supplierId) : undefined,
    page.status ? eq(purchaseOrder.status, page.status) : undefined,
    page.search ? orderSearchCondition(page.search) : undefined,
  );
}

/** Purchase orders that fit the filter, in id order, after the cursor. */
export function pagePurchaseOrders(tx: AppDatabase, page: PurchaseOrderListPage) {
  return tx
    .select()
    .from(purchaseOrder)
    .where(
      and(orderListConditions(page), page.afterId ? gt(purchaseOrder.id, page.afterId) : undefined),
    )
    .orderBy(asc(purchaseOrder.id))
    .limit(page.limit);
}

export interface OrderListStats {
  lineCount: number;
  receiptProgress: 'not_received' | 'partly_received' | 'fully_received';
}

/** Line count and receipt progress for the page's orders, in one query. */
export async function findOrderListStats(
  tx: AppDatabase,
  orderIds: readonly string[],
): Promise<Map<string, OrderListStats>> {
  if (orderIds.length === 0) {
    return new Map();
  }
  const receivedByLine = tx
    .select({
      orderLineId: goodsReceiptLine.purchaseOrderLineId,
      received: sum(goodsReceiptLine.acceptedValue).as('received'),
    })
    .from(goodsReceiptLine)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptLine.goodsReceiptId))
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.id, goodsReceiptLine.purchaseOrderLineId))
    .where(
      and(
        eq(goodsReceipt.status, 'confirmed'),
        inArray(purchaseOrderLine.purchaseOrderId, [...orderIds]),
      ),
    )
    .groupBy(goodsReceiptLine.purchaseOrderLineId)
    .as('received_by_line');
  const rows = await tx
    .select({
      orderId: purchaseOrderLine.purchaseOrderId,
      orderedValue: purchaseOrderLine.orderedValue,
      received: receivedByLine.received,
    })
    .from(purchaseOrderLine)
    .leftJoin(receivedByLine, eq(receivedByLine.orderLineId, purchaseOrderLine.id))
    .where(inArray(purchaseOrderLine.purchaseOrderId, [...orderIds]));
  const byOrder = new Map<string, { orderedValue: string; received: string }[]>();
  for (const row of rows) {
    const lines = byOrder.get(row.orderId) ?? [];
    lines.push({ orderedValue: row.orderedValue, received: row.received ?? '0' });
    byOrder.set(row.orderId, lines);
  }
  const stats = new Map<string, OrderListStats>();
  for (const orderId of orderIds) {
    const lines = byOrder.get(orderId) ?? [];
    stats.set(orderId, {
      lineCount: lines.length,
      receiptProgress: progressOfLines(lines),
    });
  }
  return stats;
}

function progressOfLines(
  lines: readonly { orderedValue: string; received: string }[],
): OrderListStats['receiptProgress'] {
  if (lines.every((line) => compareDecimal(line.received, '0') === 0)) {
    return 'not_received';
  }
  return lines.every((line) => compareDecimal(line.received, line.orderedValue) >= 0)
    ? 'fully_received'
    : 'partly_received';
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
    .where(eq(expectedReceiptLine.expectedReceiptId, receiptId))
    .orderBy(asc(expectedReceiptLine.id));
}

export async function findReceiptHeader(tx: AppDatabase, id: string) {
  const rows = await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Item, ordered quantity, order number and line number of order lines, by line id. */
export function findOrderLineHeads(tx: AppDatabase, lineIds: readonly string[]) {
  return tx
    .select({
      id: purchaseOrderLine.id,
      itemId: purchaseOrderLine.itemId,
      orderedValue: purchaseOrderLine.orderedValue,
      orderId: purchaseOrder.id,
      orderNumber: purchaseOrder.number,
      lineNumber: purchaseOrderLine.lineNumber,
    })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(inArray(purchaseOrderLine.id, [...lineIds]));
}
