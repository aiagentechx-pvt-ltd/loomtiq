import { asc, eq, inArray } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { stampInsert } from '@loomtiq/write';
import { goodsReceiptClaimReplacement } from './claim-schema';
import { goodsReceiptLine } from './schema';

/** How much of a claim the goods of one draft line replace. */
export interface NewClaimReplacement {
  supplierClaimId: string;
  quantityValue: string;
}

/** Adds what the lines of one draft say their goods replace, in one statement. */
export async function insertReplacements(
  tx: AppDatabase,
  lines: readonly { id: string; replacements?: readonly NewClaimReplacement[] }[],
  scope: ReturnType<typeof stampInsert> & { branchId: string },
): Promise<void> {
  const rows = lines.flatMap((line) =>
    (line.replacements ?? []).map((replacement) => ({
      ...scope,
      ...replacement,
      id: uuidv7(),
      goodsReceiptLineId: line.id,
    })),
  );
  if (rows.length > 0) {
    await tx.insert(goodsReceiptClaimReplacement).values(rows);
  }
}

/** What the lines of a goods receipt say their goods replace, in the order they were entered. */
export function findReplacements(tx: AppDatabase, goodsReceiptId: string) {
  return tx
    .select({
      goodsReceiptLineId: goodsReceiptClaimReplacement.goodsReceiptLineId,
      supplierClaimId: goodsReceiptClaimReplacement.supplierClaimId,
      quantityValue: goodsReceiptClaimReplacement.quantityValue,
    })
    .from(goodsReceiptClaimReplacement)
    .innerJoin(
      goodsReceiptLine,
      eq(goodsReceiptLine.id, goodsReceiptClaimReplacement.goodsReceiptLineId),
    )
    .where(eq(goodsReceiptLine.goodsReceiptId, goodsReceiptId))
    .orderBy(asc(goodsReceiptClaimReplacement.id));
}

export type ClaimReplacementRecord = Awaited<ReturnType<typeof findReplacements>>[number];

/** Takes the replacements off the lines of a draft that are about to be replaced. */
export async function deleteReplacements(tx: AppDatabase, goodsReceiptId: string): Promise<void> {
  const lineIds = tx
    .select({ id: goodsReceiptLine.id })
    .from(goodsReceiptLine)
    .where(eq(goodsReceiptLine.goodsReceiptId, goodsReceiptId));
  await tx
    .delete(goodsReceiptClaimReplacement)
    .where(inArray(goodsReceiptClaimReplacement.goodsReceiptLineId, lineIds));
}
