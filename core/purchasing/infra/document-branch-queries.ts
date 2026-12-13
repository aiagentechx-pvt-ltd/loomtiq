import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceipt, goodsReceipt, purchaseOrder } from './schema';

/** A purchasing document whose header has a history. */
export interface DocumentHistoryTarget {
  readonly entity: 'purchase_order' | 'expected_receipt' | 'goods_receipt';
  readonly documentId: string;
}

const documentTables = {
  purchase_order: purchaseOrder,
  expected_receipt: expectedReceipt,
  goods_receipt: goodsReceipt,
} as const;

/** The branch of a document the caller's scope can see, or null when there is none. */
export async function findDocumentBranch(
  tx: AppDatabase,
  target: DocumentHistoryTarget,
): Promise<string | null> {
  const table = documentTables[target.entity];
  const rows = await tx
    .select({ branchId: table.branchId })
    .from(table)
    .where(eq(table.id, target.documentId))
    .limit(1);
  return rows[0]?.branchId ?? null;
}
