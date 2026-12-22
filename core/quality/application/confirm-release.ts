import type { AppDatabase } from '@loomtiq/db';
import { findReleasedStockKeyIds } from '../infra/disposition-repository';

/**
 * Which of the stock keys asked a quality decision releases. Inventory asks before it lets held
 * stock leave `awaiting_qc` by a direct status change; the host wires this as its answer.
 */
export function confirmRelease(
  tx: AppDatabase,
  wanted: { dispositionId: string; branchId: string; stockKeyIds: readonly string[] },
): Promise<readonly string[]> {
  return findReleasedStockKeyIds(tx, wanted);
}
