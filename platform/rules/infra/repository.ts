import type { AppDatabase } from '@loomtiq/db';
import { ruleDecision } from './schema';

/** Appends one decision version. The table is insert-only for the runtime role. */
export async function insertDecisionVersion(
  tx: AppDatabase,
  row: typeof ruleDecision.$inferInsert,
): Promise<void> {
  await tx.insert(ruleDecision).values(row);
}
