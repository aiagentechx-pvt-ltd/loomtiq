import { sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from './client';
import { assertTenantContext, type TenantTransactionContext } from './tenant-context';

const SETTINGS = ['app.tenant_id', 'app.branch_ids', 'app.company_ids', 'app.user_id'] as const;

export type SessionSetting = (typeof SETTINGS)[number];

type SettingExecutor = {
  execute(query: SQL): PromiseLike<{ rows: Array<{ value: string | null }> }>;
};

export async function withTenantTransaction<T>(
  db: AppDatabase,
  context: TenantTransactionContext,
  run: (tx: AppDatabase) => Promise<T>,
): Promise<T> {
  assertTenantContext(context);
  const branchIds = context.branchIds.join(',');
  const companyIds = context.companyIds.join(',');
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      select
        set_config('app.tenant_id', ${context.tenantId}, true),
        set_config('app.branch_ids', ${branchIds}, true),
        set_config('app.company_ids', ${companyIds}, true),
        set_config('app.user_id', ${context.userId}, true)
    `);
    return run(tx as AppDatabase);
  });
}

export async function readSessionSetting(
  executor: SettingExecutor,
  name: SessionSetting,
): Promise<string | null> {
  if (!SETTINGS.includes(name)) {
    throw new Error(`Unknown session setting ${name}.`);
  }
  const result = await executor.execute(sql`select current_setting(${name}, true) as value`);
  const value = result.rows[0]?.value;
  return value ?? null;
}
