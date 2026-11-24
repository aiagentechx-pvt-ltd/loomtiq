import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';

export interface OrgSeedRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  createdBy: string;
  companyId?: string;
}

export async function orgTablesPresent(adminUrl: string): Promise<boolean> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  try {
    const result = await pool.query<{ name: string }>(
      `select c.relname as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'org'
         and c.relkind = 'r'
         and c.relname = any($1::text[])`,
      [['company', 'branch']],
    );
    const names = new Set(result.rows.map((row) => row.name));
    return names.has('company') && names.has('branch');
  } finally {
    await pool.end();
  }
}

/** Insert or update company and branch rows. The caller has already checked the tables exist. */
export async function upsertOrgRows(
  adminUrl: string,
  companies: readonly OrgSeedRow[],
  branches: readonly OrgSeedRow[],
): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    try {
      for (const row of companies) {
        await client.query(
          `insert into org.company (
             id, tenant_id, code, name, created_by, created_at, updated_by, updated_at, version
           ) values ($1, $2, $3, $4, $5, now(), $5, now(), 1)
           on conflict (id) do update set
             tenant_id = excluded.tenant_id,
             code = excluded.code,
             name = excluded.name,
             updated_by = excluded.updated_by,
             updated_at = now(),
             version = org.company.version + 1`,
          [row.id, row.tenantId, row.code, row.name, row.createdBy],
        );
      }
      for (const row of branches) {
        await client.query(
          `insert into org.branch (
             id, tenant_id, company_id, code, name, created_by, created_at, updated_by, updated_at, version
           ) values ($1, $2, $3, $4, $5, $6, now(), $6, now(), 1)
           on conflict (id) do update set
             tenant_id = excluded.tenant_id,
             company_id = excluded.company_id,
             code = excluded.code,
             name = excluded.name,
             updated_by = excluded.updated_by,
             updated_at = now(),
             version = org.branch.version + 1`,
          [row.id, row.tenantId, row.companyId, row.code, row.name, row.createdBy],
        );
      }
      await client.query('commit');
    } catch (error) {
      try {
        await client.query('rollback');
      } catch {
        // The session is already aborting.
      }
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}
