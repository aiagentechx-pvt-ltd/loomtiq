import { ignoreAdminShutdown, type AppDatabase } from '@loomtiq/db';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';

function adminPool(url: string): Pool {
  return ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
}

/** A tenant-owned table in its own schema, created as the migration user. */
export async function createReceiptTable(adminUrl: string): Promise<void> {
  const pool = adminPool(adminUrl);
  try {
    await pool.query('create schema if not exists jobs_probe');
    await pool.query(
      `create table if not exists jobs_probe.receipt (
         workflow_id text primary key,
         tenant_id uuid not null,
         executions integer not null
       )`,
    );
    await pool.query(
      rowLevelSecuritySql({ schema: 'jobs_probe', table: 'receipt', ownership: 'tenant' }),
    );
    await pool.query('grant usage on schema jobs_probe to loomtiq_app');
    await pool.query('grant select, insert, update, delete on jobs_probe.receipt to loomtiq_app');
    await pool.query('truncate jobs_probe.receipt');
  } finally {
    await pool.end();
  }
}

/** Inserts the receipt, or counts one more execution of the same workflow. */
export async function recordReceipt(tx: AppDatabase, workflowId: string): Promise<number> {
  const result = await tx.execute(sql`
    insert into jobs_probe.receipt (workflow_id, tenant_id, executions)
    values (${workflowId}, current_setting('app.tenant_id')::uuid, 1)
    on conflict (workflow_id) do update set executions = jobs_probe.receipt.executions + 1
    returning executions`);
  return Number((result.rows[0] as { executions: number }).executions);
}

export async function countReceipts(db: AppDatabase): Promise<number> {
  const result = await db.execute(sql`select count(*)::int as count from jobs_probe.receipt`);
  return Number((result.rows[0] as { count: number }).count);
}

/** Executions per workflow id, read as the migration user so RLS does not hide rows. */
export async function executionsByWorkflow(adminUrl: string): Promise<Record<string, number>> {
  const pool = adminPool(adminUrl);
  try {
    const result = await pool.query<{ workflow_id: string; executions: number }>(
      'select workflow_id, executions from jobs_probe.receipt',
    );
    return Object.fromEntries(result.rows.map((row) => [row.workflow_id, row.executions]));
  } finally {
    await pool.end();
  }
}

export async function dbosDatabaseTables(adminUrl: string): Promise<string[]> {
  const pool = adminPool(adminUrl);
  try {
    const result = await pool.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'dbos'`,
    );
    return result.rows.map((row) => row.table_name);
  } finally {
    await pool.end();
  }
}

/** Whether the runtime role can create objects in the `dbos` schema. */
export async function appCanCreateInDbos(appUrl: string): Promise<boolean> {
  const pool = adminPool(appUrl);
  try {
    await pool.query('create table dbos.rogue (id int)');
    await pool.query('drop table dbos.rogue');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}
