import { and, asc, eq, gt, inArray, isNotNull, ne, notExists, or, sql, sum } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceiptLineProgress } from './line-progress-schema';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptLine,
  purchaseOrder,
  purchaseOrderLine,
} from './schema';

export interface OpenLinePage {
  branchId: string;
  supplierId: string;
  afterId?: string | undefined;
  limit: number;
}

/** Accepted quantity of confirmed goods receipts on the order line (inside a subquery). */
function receivedOnLine(tx: AppDatabase) {
  return tx
    .select({ received: sum(goodsReceiptLine.acceptedValue) })
    .from(goodsReceiptLine)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptLine.goodsReceiptId))
    .where(
      and(
        eq(goodsReceiptLine.purchaseOrderLineId, purchaseOrderLine.id),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    );
}

/** A line still open: more ordered than confirmed goods receipts have accepted. */
export function isOpenLine(tx: AppDatabase): SQL | undefined {
  return and(
    eq(purchaseOrderLine.status, 'open'),
    gt(purchaseOrderLine.orderedValue, sql`coalesce((${receivedOnLine(tx)}), 0)`),
  );
}

/** An open line of a confirmed order at the branch. */
function openLineConditions(tx: AppDatabase, branchId: string): SQL | undefined {
  return and(
    eq(purchaseOrder.status, 'confirmed'),
    eq(purchaseOrder.branchId, branchId),
    isOpenLine(tx),
  );
}

/** The open lines of one supplier at the branch, in line id order, after the cursor. */
export function pageOpenLines(tx: AppDatabase, page: OpenLinePage) {
  return tx
    .select({
      id: purchaseOrderLine.id,
      lineNumber: purchaseOrderLine.lineNumber,
      itemId: purchaseOrderLine.itemId,
      orderedValue: purchaseOrderLine.orderedValue,
      orderedUnit: purchaseOrderLine.orderedUnit,
      expectedDate: purchaseOrderLine.expectedDate,
      orderId: purchaseOrder.id,
      orderNumber: purchaseOrder.number,
    })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(
      and(
        eq(purchaseOrder.supplierId, page.supplierId),
        openLineConditions(tx, page.branchId),
        page.afterId ? gt(purchaseOrderLine.id, page.afterId) : undefined,
      ),
    )
    .orderBy(asc(purchaseOrderLine.id))
    .limit(page.limit);
}

/** Ids of the suppliers with at least one open line at the branch. */
export async function findSuppliersWithOpenLines(
  tx: AppDatabase,
  branchId: string,
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ supplierId: purchaseOrder.supplierId })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(openLineConditions(tx, branchId));
  return rows.map((row) => row.supplierId);
}

/** A confirmed goods receipt names the expected receipt (inside a subquery). */
export function confirmedReceiptsOf(tx: AppDatabase) {
  return tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(
      and(
        eq(goodsReceipt.expectedReceiptId, expectedReceipt.id),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    );
}

/**
 * Quantity that live expected receipts (draft or submitted) still promise by order line, in one
 * query: the rest of one with a confirmed part, and all that was declared by one without. A receipt
 * confirmed before the progress of its lines was kept promises nothing more. `exceptReceiptId`
 * leaves one receipt out.
 */
export async function sumDeclaredByOrderLine(
  tx: AppDatabase,
  orderLineIds: readonly string[],
  exceptReceiptId: string | null = null,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      orderLineId: expectedReceiptLine.purchaseOrderLineId,
      declared: sum(
        sql`coalesce(${expectedReceiptLineProgress.stillExpectedValue}, ${expectedReceiptLine.quantityValue})`,
      ),
    })
    .from(expectedReceiptLine)
    .innerJoin(expectedReceipt, eq(expectedReceipt.id, expectedReceiptLine.expectedReceiptId))
    .leftJoin(
      expectedReceiptLineProgress,
      eq(expectedReceiptLineProgress.expectedReceiptLineId, expectedReceiptLine.id),
    )
    .where(
      and(
        inArray(expectedReceiptLine.purchaseOrderLineId, [...orderLineIds]),
        inArray(expectedReceipt.status, ['draft', 'submitted']),
        exceptReceiptId === null ? undefined : ne(expectedReceipt.id, exceptReceiptId),
        or(isNotNull(expectedReceiptLineProgress.id), notExists(confirmedReceiptsOf(tx))),
      ),
    )
    .groupBy(expectedReceiptLine.purchaseOrderLineId);
  return new Map(rows.map((row) => [row.orderLineId, row.declared ?? '0']));
}
