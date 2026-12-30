import { and, gt, inArray, ne, sum } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { supplierClaim } from './claim-schema';

/** What was claimed, and the one record that claimed it. */
export interface NewClaim {
  purchaseOrderLineId: string;
  source:
    | { goodsReceiptId: string; goodsReceiptDiscrepancyId: string }
    | { expectedReceiptLineClosureId: string };
  kind: string;
  quantityValue: string;
  unit: string;
  reasonCode: string;
  note: string | null;
}

export type ClaimRecord = typeof supplierClaim.$inferSelect;

/** Adds the claims of one command in one statement, all of them open, and answers them as stored. */
export function insertClaims(
  tx: AppDatabase,
  made: {
    /** The goods receipt or expected receipt they come from. */
    document: { branchId: string; supplierId: string };
    claims: readonly NewClaim[];
    /** The branch's business date. */
    claimedOn: string;
    stamp: WriteStamp;
  },
): Promise<ClaimRecord[]> {
  const { document, claims, claimedOn } = made;
  const stamp = stampInsert({ ...made.stamp, version: 1 });
  return tx
    .insert(supplierClaim)
    .values(
      claims.map(({ source, ...claim }) => ({
        ...stamp,
        ...source,
        ...claim,
        id: uuidv7(),
        branchId: document.branchId,
        supplierId: document.supplierId,
        openValue: claim.quantityValue,
        status: 'open',
        claimedOn,
      })),
    )
    .returning();
}

/**
 * What is still open of the claims for goods that are owed, by order line; an order line without one
 * has no entry. An excess claim is left out: nothing is owed for goods that were too many.
 */
export async function sumOpenClaims(
  tx: AppDatabase,
  orderLineIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx
    .select({ orderLineId: supplierClaim.purchaseOrderLineId, open: sum(supplierClaim.openValue) })
    .from(supplierClaim)
    .where(
      and(
        inArray(supplierClaim.purchaseOrderLineId, [...orderLineIds]),
        gt(supplierClaim.openValue, '0'),
        ne(supplierClaim.kind, 'excess'),
      ),
    )
    .groupBy(supplierClaim.purchaseOrderLineId);
  return new Map(rows.map((row) => [row.orderLineId, row.open ?? '0']));
}
