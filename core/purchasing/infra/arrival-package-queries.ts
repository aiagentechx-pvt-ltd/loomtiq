import { and, count, eq, notExists } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceiptUnit } from './declared-package-schema';
import { expectedReceipt, goodsReceipt } from './schema';

/**
 * The submitted expected receipts of a branch that declare packages and have no confirmed goods receipt.
 * The confirmed ones are left out here, because their expected receipt keeps the status `submitted`.
 */
export function findOpenDeclarations(tx: AppDatabase, branchId: string) {
  const confirmed = tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(
      and(
        eq(goodsReceipt.expectedReceiptId, expectedReceipt.id),
        eq(goodsReceipt.status, 'confirmed'),
      ),
    );
  return tx
    .select({
      expectedReceiptId: expectedReceipt.id,
      expectedArrivalDate: expectedReceipt.expectedArrivalDate,
      packageCount: count(),
    })
    .from(expectedReceipt)
    .innerJoin(expectedReceiptUnit, eq(expectedReceiptUnit.expectedReceiptId, expectedReceipt.id))
    .where(
      and(
        eq(expectedReceipt.branchId, branchId),
        eq(expectedReceipt.status, 'submitted'),
        notExists(confirmed),
      ),
    )
    .groupBy(expectedReceipt.id, expectedReceipt.expectedArrivalDate);
}
