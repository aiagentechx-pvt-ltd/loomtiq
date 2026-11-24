import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/** Run an UPDATE or DELETE on the decision table as the app role and return the error message. */
export async function tryMutation(
  db: AppDatabase,
  tenantId: string,
  statement: 'update' | 'delete',
): Promise<string | null> {
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
      if (statement === 'update') {
        await tx.execute(sql`update rules.rule_decision set version = version + 100`);
      } else {
        await tx.execute(sql`delete from rules.rule_decision`);
      }
    });
    return null;
  } catch (error) {
    const cause = (error as { cause?: Error }).cause;
    return cause?.message ?? (error as Error).message;
  }
}
