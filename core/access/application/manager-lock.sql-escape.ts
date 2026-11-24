import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/**
 * Transaction-scoped lock, released on commit or rollback.
 * `pg_advisory_xact_lock` is re-entrant in the same transaction.
 * The second key is hashtext of the verified tenant id in `app.tenant_id`.
 */
export async function lockTenantManagerChanges(tx: AppDatabase, namespace: number): Promise<void> {
  await tx.execute(sql`
    select pg_advisory_xact_lock(
      ${namespace}::int,
      hashtext(current_setting('app.tenant_id', true))
    )
  `);
}
