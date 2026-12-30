import { and, asc, eq, gt, inArray, ne, sum } from 'drizzle-orm';
import type { settledWithGoods, settledWithoutGoods } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type { ClaimBalance } from '../domain/supplier-claim';
import { supplierClaim, supplierClaimEntry } from './claim-schema';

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

/** The claim, held until the transaction ends, so two people cannot both take the same open quantity. */
export async function lockClaim(tx: AppDatabase, id: string): Promise<ClaimRecord | null> {
  const rows = await tx.select().from(supplierClaim).where(eq(supplierClaim.id, id)).for('update');
  return rows[0] ?? null;
}

/** Several claims, not held. */
export function findClaims(tx: AppDatabase, ids: readonly string[]): Promise<ClaimRecord[]> {
  return tx
    .select()
    .from(supplierClaim)
    .where(inArray(supplierClaim.id, [...ids]));
}

/** Several claims, held like one. Always in the order of their ids, so two commands cannot deadlock. */
export function lockClaims(tx: AppDatabase, ids: readonly string[]): Promise<ClaimRecord[]> {
  return tx
    .select()
    .from(supplierClaim)
    .where(inArray(supplierClaim.id, [...ids]))
    .orderBy(asc(supplierClaim.id))
    .for('update');
}

/** What was settled or withdrawn of a claim: with a goods receipt, or for a reason. */
export type NewClaimEntry = { quantityValue: string; enteredByName: string } & (
  | { kind: typeof settledWithGoods; goodsReceiptId: string }
  | { kind: typeof settledWithoutGoods | 'withdrawn'; reason: string }
);

/** Stores what is left of a held claim and adds the entry that says why. */
export async function storeClaimChange(
  tx: AppDatabase,
  change: {
    claim: ClaimRecord;
    left: ClaimBalance;
    entry: NewClaimEntry;
    stamp: WriteStamp;
  },
): Promise<void> {
  const { claim, left, entry, stamp } = change;
  await tx
    .update(supplierClaim)
    .set({
      openValue: left.open,
      status: left.status,
      ...stampUpdate({ ...stamp, version: claim.version + 1 }),
    })
    .where(eq(supplierClaim.id, claim.id));
  await tx.insert(supplierClaimEntry).values({
    ...stampInsert({ ...stamp, version: 1 }),
    ...entry,
    id: uuidv7(),
    branchId: claim.branchId,
    supplierClaimId: claim.id,
  });
}
