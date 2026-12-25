import type { AppDatabase } from '@loomtiq/db';
import { findStockKeysInOpenRequests } from '../infra/disposition-repository';

/**
 * Which of these stock keys an open request of the branch names already, as its own key or as the key
 * of one of its handling units. `create_inspection_request` refuses a second request on such a key
 * when it has no source document or comes from production output, so a module that opens one of those
 * leaves the keys out. A goods receipt's request is never refused for this: receipts can share a
 * stock key. The ids come back as asked. Read inside the caller's transaction, without a lock.
 */
export async function readStockKeysInOpenRequest(
  tx: AppDatabase,
  wanted: { readonly branchId: string; readonly stockKeyIds: readonly string[] },
): Promise<ReadonlySet<string>> {
  return findStockKeysInOpenRequests(tx, wanted);
}
