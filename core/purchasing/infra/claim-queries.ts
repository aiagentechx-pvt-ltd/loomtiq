import { and, asc, desc, eq, gt, inArray, lt, sum } from 'drizzle-orm';
import type { SupplierClaimStatus } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { supplierClaim, supplierClaimEntry } from './claim-schema';
import { expectedReceiptLineClosure } from './line-progress-schema';
import { goodsReceipt, goodsReceiptLine } from './schema';

interface ClaimPage {
  branchId: string;
  statuses?: readonly SupplierClaimStatus[] | undefined;
  supplierId?: string | undefined;
  purchaseOrderLineId?: string | undefined;
  /** The last claim of the page before. */
  afterId?: string | undefined;
  limit: number;
}

/** A claim with the number of its goods receipt, or the expected receipt whose rest was closed. */
function claimsWithSource(tx: AppDatabase) {
  return tx
    .select({
      claim: supplierClaim,
      goodsReceiptNumber: goodsReceipt.number,
      closedExpectedReceiptId: expectedReceiptLineClosure.expectedReceiptId,
    })
    .from(supplierClaim)
    .leftJoin(goodsReceipt, eq(goodsReceipt.id, supplierClaim.goodsReceiptId))
    .leftJoin(
      expectedReceiptLineClosure,
      eq(expectedReceiptLineClosure.id, supplierClaim.expectedReceiptLineClosureId),
    );
}

export type ClaimWithSource = Awaited<ReturnType<typeof pageClaims>>[number];

/** The claims of a branch that fit the filter, newest first. */
export function pageClaims(tx: AppDatabase, page: ClaimPage) {
  const { statuses, supplierId, purchaseOrderLineId, afterId } = page;
  return claimsWithSource(tx)
    .where(
      and(
        eq(supplierClaim.branchId, page.branchId),
        statuses ? inArray(supplierClaim.status, [...statuses]) : undefined,
        supplierId ? eq(supplierClaim.supplierId, supplierId) : undefined,
        purchaseOrderLineId
          ? eq(supplierClaim.purchaseOrderLineId, purchaseOrderLineId)
          : undefined,
        afterId ? lt(supplierClaim.id, afterId) : undefined,
      ),
    )
    .orderBy(desc(supplierClaim.id))
    .limit(page.limit);
}

export async function findClaimWithSource(
  tx: AppDatabase,
  claim: { id: string; branchId: string },
): Promise<ClaimWithSource | null> {
  const rows = await claimsWithSource(tx).where(
    and(eq(supplierClaim.id, claim.id), eq(supplierClaim.branchId, claim.branchId)),
  );
  return rows[0] ?? null;
}

/** The history of a claim, oldest first, with the number of the goods receipt that replaced the goods. */
export function findClaimEntries(tx: AppDatabase, claimId: string) {
  return tx
    .select({ entry: supplierClaimEntry, goodsReceiptNumber: goodsReceipt.number })
    .from(supplierClaimEntry)
    .leftJoin(goodsReceipt, eq(goodsReceipt.id, supplierClaimEntry.goodsReceiptId))
    .where(eq(supplierClaimEntry.supplierClaimId, claimId))
    .orderBy(asc(supplierClaimEntry.id));
}

/**
 * What each goods receipt confirmed after the claim was made accepted of its order line, newest
 * first. Goods that came before cannot be the replacement (ADR-0025, C4).
 */
export async function findLaterReceipts(
  tx: AppDatabase,
  claim: { branchId: string; purchaseOrderLineId: string; createdAt: Date },
) {
  const rows = await tx
    .select({
      id: goodsReceipt.id,
      number: goodsReceipt.number,
      confirmedOn: goodsReceipt.confirmedOn,
      accepted: sum(goodsReceiptLine.acceptedValue),
    })
    .from(goodsReceipt)
    .innerJoin(goodsReceiptLine, eq(goodsReceiptLine.goodsReceiptId, goodsReceipt.id))
    .where(
      and(
        eq(goodsReceipt.branchId, claim.branchId),
        eq(goodsReceipt.status, 'confirmed'),
        eq(goodsReceiptLine.purchaseOrderLineId, claim.purchaseOrderLineId),
        gt(goodsReceipt.confirmedAt, claim.createdAt),
      ),
    )
    .groupBy(goodsReceipt.id)
    .orderBy(desc(goodsReceipt.confirmedAt));
  return rows.map((row) => ({ ...row, accepted: row.accepted ?? '0' }));
}

/** What these goods receipts settled already of the claims of an order line, by goods receipt. */
export async function sumSettledByReceipt(
  tx: AppDatabase,
  settled: { goodsReceiptIds: readonly string[]; purchaseOrderLineId: string },
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx
    .select({
      goodsReceiptId: supplierClaimEntry.goodsReceiptId,
      quantity: sum(supplierClaimEntry.quantityValue),
    })
    .from(supplierClaimEntry)
    .innerJoin(supplierClaim, eq(supplierClaim.id, supplierClaimEntry.supplierClaimId))
    .where(
      and(
        inArray(supplierClaimEntry.goodsReceiptId, [...settled.goodsReceiptIds]),
        eq(supplierClaim.purchaseOrderLineId, settled.purchaseOrderLineId),
      ),
    )
    .groupBy(supplierClaimEntry.goodsReceiptId);
  return new Map(rows.map((row) => [row.goodsReceiptId ?? '', row.quantity ?? '0']));
}
