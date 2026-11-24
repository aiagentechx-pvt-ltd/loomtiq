import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { RulesInputError } from './domain/errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Open a transaction whose row-level security scope is one tenant. Decision
 * tables are tenant-owned, so only `app.tenant_id` is needed and no user or
 * branch scope is set.
 */
export async function withTenantSession<T>(
  db: AppDatabase,
  tenantId: string,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  if (!UUID.test(tenantId)) {
    throw new RulesInputError('tenantId must be a UUID.');
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return run(tx as AppDatabase);
  });
}
