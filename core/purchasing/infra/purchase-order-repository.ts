import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { purchaseOrder, purchaseOrderLine } from './schema';

export interface PurchaseOrderRecord {
  id: string;
  branchId: string;
  supplierId: string;
  number: string | null;
  revision: number;
  status: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

/** A line with the order facts that decide whether it can be received against. */
export interface OrderLineRecord {
  id: string;
  itemId: string;
  orderedValue: string;
  unit: string;
  status: string;
  orderStatus: string;
  supplierId: string;
}

export interface NewPurchaseOrder {
  id: string;
  branchId: string;
  supplierId: string;
  orderDate: string;
  currency: string | null;
  note: string | null;
  sourceSystemKey: string;
  sourceExternalId: string | null;
}

export interface NewPurchaseOrderLine {
  id: string;
  lineNumber: number;
  itemId: string;
  orderedValue: string;
  orderedUnit: string;
  expectedDate: string | null;
  unitPriceAmount: string | null;
  unitPriceCurrency: string | null;
  note: string | null;
}

export async function insertPurchaseOrder(
  tx: AppDatabase,
  input: { order: NewPurchaseOrder; lines: readonly NewPurchaseOrderLine[]; stamp: WriteStamp },
): Promise<void> {
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await tx.insert(purchaseOrder).values({
    ...stamp,
    ...input.order,
    status: 'draft',
  });
  await tx.insert(purchaseOrderLine).values(
    input.lines.map((line) => ({
      ...stamp,
      ...line,
      branchId: input.order.branchId,
      purchaseOrderId: input.order.id,
      status: 'open',
    })),
  );
}

export async function findPurchaseOrder(
  tx: AppDatabase,
  id: string,
): Promise<PurchaseOrderRecord | null> {
  const rows = await tx.select().from(purchaseOrder).where(eq(purchaseOrder.id, id)).limit(1);
  return rows[0] ?? null;
}

/** The primary key of an order line: a client may choose the id, so it can already be stored. */
export const PURCHASE_ORDER_LINE_PRIMARY_KEY = 'purchase_order_line_pkey';

/** The unique index that lets one source document make only one order per tenant. */
export const PURCHASE_ORDER_SOURCE_INDEX = 'purchase_order_tenant_source_uidx';

/** One purchase order per number in a tenant. */
export const PURCHASE_ORDER_NUMBER_INDEX = 'purchase_order_tenant_number_uidx';

/** The order already made from this source document, or null. */
export async function findPurchaseOrderBySource(
  tx: AppDatabase,
  source: { systemKey: string; externalId: string },
): Promise<PurchaseOrderRecord | null> {
  const rows = await tx
    .select()
    .from(purchaseOrder)
    .where(
      and(
        eq(purchaseOrder.sourceSystemKey, source.systemKey),
        eq(purchaseOrder.sourceExternalId, source.externalId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Orders already made from this system for any of the external ids; unknown ids are left out. */
export async function findPurchaseOrdersBySourceExternalIds(
  tx: AppDatabase,
  source: { systemKey: string; externalIds: readonly string[] },
): Promise<readonly { id: string; number: string | null; sourceExternalId: string }[]> {
  if (source.externalIds.length === 0) return [];
  const rows = await tx
    .select({
      id: purchaseOrder.id,
      number: purchaseOrder.number,
      sourceExternalId: purchaseOrder.sourceExternalId,
    })
    .from(purchaseOrder)
    .where(
      and(
        eq(purchaseOrder.sourceSystemKey, source.systemKey),
        inArray(purchaseOrder.sourceExternalId, [...source.externalIds]),
      ),
    );
  return rows.flatMap((row) =>
    row.sourceExternalId === null
      ? []
      : [{ id: row.id, number: row.number, sourceExternalId: row.sourceExternalId }],
  );
}

/** One query for the branch's lines and the facts of their orders. Any other id is left out. */
export async function findOrderLines(
  tx: AppDatabase,
  branchId: string,
  ids: readonly string[],
): Promise<OrderLineRecord[]> {
  const rows = await tx
    .select({
      id: purchaseOrderLine.id,
      itemId: purchaseOrderLine.itemId,
      orderedValue: purchaseOrderLine.orderedValue,
      unit: purchaseOrderLine.orderedUnit,
      status: purchaseOrderLine.status,
      orderStatus: purchaseOrder.status,
      supplierId: purchaseOrder.supplierId,
    })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(and(eq(purchaseOrderLine.branchId, branchId), inArray(purchaseOrderLine.id, [...ids])));
  return rows;
}

/**
 * Holds these order lines until the transaction ends and returns what each one ordered. Rows are
 * taken in id order so two saves over the same lines wait for each other instead of deadlocking. The
 * lock leaves the key free: a draft that only names one of these lines need not wait.
 */
export async function lockOrderLines(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx
    .select({ id: purchaseOrderLine.id, orderedValue: purchaseOrderLine.orderedValue })
    .from(purchaseOrderLine)
    .where(inArray(purchaseOrderLine.id, [...ids]))
    .orderBy(asc(purchaseOrderLine.id))
    .for('no key update');
  return new Map(rows.map((row) => [row.id, row.orderedValue]));
}

/** Sets the number and confirms the order, only if the stored version is still the one read. */
export async function confirmPurchaseOrderRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; number: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(purchaseOrder)
    .set({
      number: input.number,
      status: 'confirmed',
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(eq(purchaseOrder.id, input.current.id), eq(purchaseOrder.version, input.current.version)),
    )
    .returning({ id: purchaseOrder.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}
