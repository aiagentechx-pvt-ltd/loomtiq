import { desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { goodsReceiptPackageWeight } from './declared-package-schema';

/** Every weighing of a goods receipt's packages in the caller's scope, newest first, in one query. */
export function findWeighingsOfReceipt(tx: AppDatabase, goodsReceiptId: string) {
  return tx
    .select()
    .from(goodsReceiptPackageWeight)
    .where(eq(goodsReceiptPackageWeight.goodsReceiptId, goodsReceiptId))
    .orderBy(desc(goodsReceiptPackageWeight.id));
}
