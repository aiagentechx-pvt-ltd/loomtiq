import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/** Replace the transaction branch list. The value is a parameter, not SQL text. */
export async function setSessionBranchIds(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<void> {
  await tx.execute(sql`select set_config('app.branch_ids', ${branchIds.join(',')}, true)`);
}
