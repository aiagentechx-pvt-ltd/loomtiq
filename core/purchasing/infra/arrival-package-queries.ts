import { and, eq, not } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { isFinished } from './read-stage-queries';
import { expectedReceipt } from './schema';

/**
 * The submitted expected receipts of a branch that can still bring packages. A finished one can keep
 * the status `submitted`: a delivery confirmed before progress was kept does.
 */
export function findUnfinishedReceipts(tx: AppDatabase, branchId: string) {
  return tx
    .select({ id: expectedReceipt.id, expectedArrivalDate: expectedReceipt.expectedArrivalDate })
    .from(expectedReceipt)
    .where(
      and(
        eq(expectedReceipt.branchId, branchId),
        eq(expectedReceipt.status, 'submitted'),
        not(isFinished(tx)),
      ),
    );
}
