import type { AppDatabase } from '@loomtiq/db';
import {
  findExpectedReceiptsByIds,
  type ExpectedReceiptSummary,
} from '../infra/expected-receipt-repository';

/** What another module may know about an expected receipt. */
export type ExpectedReceiptLookup = ExpectedReceiptSummary;

/** Expected receipts by id, one query, in the caller's scope. Unknown or out-of-scope ids are left out. */
export async function readExpectedReceiptsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ExpectedReceiptLookup[]> {
  if (ids.length === 0) {
    return [];
  }
  return findExpectedReceiptsByIds(tx, ids);
}
