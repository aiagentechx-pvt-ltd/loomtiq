import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { isOpenLine } from './open-line-queries';
import { gatePass } from './gate-pass-schema';
import { expectedReceipt, purchaseOrder, purchaseOrderLine } from './schema';

/** Confirmed orders of the supplier that still have an open line, newest first, with their line counts. */
export function pageOpenOrdersOf(tx: AppDatabase, supplierId: string, limit: number) {
  const open = isOpenLine(tx);
  return tx
    .select({
      id: purchaseOrder.id,
      number: purchaseOrder.number,
      branchId: purchaseOrder.branchId,
      orderDate: purchaseOrder.orderDate,
      lineCount: sql<number>`count(*)`.mapWith(Number),
      openLineCount: sql<number>`count(*) filter (where ${open})`.mapWith(Number),
      nextExpectedDate: sql<
        string | null
      >`min(${purchaseOrderLine.expectedDate}) filter (where ${open})`,
    })
    .from(purchaseOrder)
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.purchaseOrderId, purchaseOrder.id))
    .where(and(eq(purchaseOrder.supplierId, supplierId), eq(purchaseOrder.status, 'confirmed')))
    .groupBy(purchaseOrder.id)
    .having(sql`count(*) filter (where ${open}) > 0`)
    .orderBy(desc(purchaseOrder.orderDate), desc(purchaseOrder.id))
    .limit(limit);
}

/** One confirmed order of the supplier. The supplier is checked here as well as by the database policies. */
export async function findConfirmedOrderOf(
  tx: AppDatabase,
  supplierId: string,
  purchaseOrderId: string,
) {
  const rows = await tx
    .select({
      id: purchaseOrder.id,
      number: purchaseOrder.number,
      branchId: purchaseOrder.branchId,
      orderDate: purchaseOrder.orderDate,
    })
    .from(purchaseOrder)
    .where(
      and(
        eq(purchaseOrder.id, purchaseOrderId),
        eq(purchaseOrder.supplierId, supplierId),
        eq(purchaseOrder.status, 'confirmed'),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** The supplier's expected receipts that are not voided, newest expected arrival first. */
export function pageShipmentsOf(tx: AppDatabase, supplierId: string, limit: number) {
  return tx
    .select()
    .from(expectedReceipt)
    .where(and(eq(expectedReceipt.supplierId, supplierId), ne(expectedReceipt.status, 'voided')))
    .orderBy(desc(expectedReceipt.expectedArrivalDate), desc(expectedReceipt.id))
    .limit(limit);
}

/** The gate passes of the expected receipts, in one query. */
export function findGatePassesOf(tx: AppDatabase, expectedReceiptIds: readonly string[]) {
  return tx
    .select({
      expectedReceiptId: gatePass.expectedReceiptId,
      gatePassId: gatePass.id,
      number: gatePass.number,
      issuedAt: gatePass.issuedAt,
    })
    .from(gatePass)
    .where(inArray(gatePass.expectedReceiptId, [...expectedReceiptIds]));
}
