import type { AppDatabase } from '@loomtiq/db';
import { listVisibleBranchesById } from '../infra/repository';

/**
 * Branch id to name, read on the caller's open transaction so row-level security applies. An id the
 * caller cannot see is absent. Without an open transaction, use `readBranchNames`.
 */
export async function findBranchNames(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<Map<string, string>> {
  const branches = await listVisibleBranchesById(tx, [...new Set(branchIds)]);
  return new Map(branches.map((branch) => [branch.id, branch.name]));
}
