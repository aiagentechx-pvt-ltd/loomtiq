import { sql } from 'drizzle-orm';
import { escapeIdentifier, Pool, type PoolClient } from 'pg';
import { ignoreAdminShutdown, type AppDatabase } from '@loomtiq/db';
import { rowLevelSecuritySql, type RowOwnership } from '@loomtiq/tenancy';

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const BREAKPOINT = '\n--> statement-breakpoint\n';

export interface ProbeLot {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
}

export interface ProbeWarehouse {
  id: string;
  tenantId: string;
  companyId: string;
  name: string;
}

export interface ProbeMaterial {
  id: string;
  tenantId: string;
  name: string;
}

/** Append-only probe: app role may select and insert, not update or delete. */
export interface ProbeLedger {
  id: string;
  tenantId: string;
  name: string;
}

export interface AuditProbeRow {
  id: string;
  tenantId: string;
  changeSetId: string;
  actorId: string;
  entityId: string;
}

/**
 * Probe tables live only in the harness database. They are not a module:
 * `discoverModules` would apply an `infra/migration.json` to every database.
 */
export async function installProbeTables(adminUrl: string): Promise<void> {
  await withAdmin(adminUrl, async (client) => {
    await client.query('begin');
    try {
      const existing = await client.query<{ present: string | null }>(
        `select to_regclass('testing_probe.lot')::text as present`,
      );
      if (!existing.rows[0]?.present) {
        await client.query('create schema testing_probe');
        await client.query(
          `create table testing_probe.lot (
             id uuid primary key,
             tenant_id uuid not null,
             branch_id uuid not null,
             name text not null
           )`,
        );
        await applyRls(client, 'testing_probe', 'lot', 'branch');
        await client.query(
          `create table testing_probe.warehouse (
             id uuid primary key,
             tenant_id uuid not null,
             company_id uuid not null,
             name text not null
           )`,
        );
        await applyRls(client, 'testing_probe', 'warehouse', 'company');
        await client.query(
          `create table testing_probe.material (
             id uuid primary key,
             tenant_id uuid not null,
             name text not null
           )`,
        );
        await applyRls(client, 'testing_probe', 'material', 'tenant');
        await client.query('grant usage on schema testing_probe to loomtiq_app');
        await client.query(
          `grant select, insert, update, delete on all tables in schema testing_probe to loomtiq_app`,
        );
      }
      const ledger = await client.query<{ present: string | null }>(
        `select to_regclass('testing_probe.ledger')::text as present`,
      );
      if (!ledger.rows[0]?.present) {
        await client.query(
          `create table testing_probe.ledger (
             id uuid primary key,
             tenant_id uuid not null,
             name text not null
           )`,
        );
        await applyRls(client, 'testing_probe', 'ledger', 'tenant');
        await client.query(
          'grant select, insert on table testing_probe.ledger to loomtiq_app',
        );
      }
      await client.query('commit');
    } catch (error) {
      await rollback(client);
      throw error;
    }
  });
}

/** Local stand-in for the org tables the org module owns. Not registered as a module. */
export async function installOrgTables(adminUrl: string): Promise<void> {
  await withAdmin(adminUrl, async (client) => {
    await client.query('begin');
    try {
      const existing = await client.query<{ present: string | null }>(
        `select to_regclass('org.company')::text as present`,
      );
      if (existing.rows[0]?.present) {
        await client.query('commit');
        return;
      }
      await client.query('create schema org');
      await client.query(
        `create table org.company (
           id uuid primary key,
           tenant_id uuid not null,
           code text not null,
           name text not null,
           created_by uuid not null,
           created_at timestamptz not null,
           updated_by uuid not null,
           updated_at timestamptz not null,
           version integer not null,
           unique (tenant_id, code)
         )`,
      );
      await applyRls(client, 'org', 'company', 'tenant');
      await client.query(
        `create table org.branch (
           id uuid primary key,
           tenant_id uuid not null,
           company_id uuid not null,
           code text not null,
           name text not null,
           created_by uuid not null,
           created_at timestamptz not null,
           updated_by uuid not null,
           updated_at timestamptz not null,
           version integer not null,
           unique (tenant_id, code)
         )`,
      );
      await applyRls(client, 'org', 'branch', 'company');
      await client.query('grant usage on schema org to loomtiq_app');
      await client.query(
        'grant select, insert, update, delete on all tables in schema org to loomtiq_app',
      );
      await client.query('commit');
    } catch (error) {
      await rollback(client);
      throw error;
    }
  });
}

export async function dropOrgTables(adminUrl: string): Promise<void> {
  await withAdmin(adminUrl, async (client) => {
    await client.query('drop schema if exists org cascade');
  });
}

export async function currentDatabase(connectionString: string): Promise<string> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ name: string }>('select current_database() as name');
    return result.rows[0]?.name ?? '';
  });
}

export async function schemaExists(connectionString: string, schema: string): Promise<boolean> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ exists: boolean }>(
      'select exists(select 1 from pg_namespace where nspname = $1) as exists',
      [schema],
    );
    return result.rows[0]?.exists === true;
  });
}

export async function tableOwner(
  connectionString: string,
  schema: string,
  table: string,
): Promise<string | null> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ owner: string }>(
      `select r.rolname as owner
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_roles r on r.oid = c.relowner
       where n.nspname = $1 and c.relname = $2`,
      [schema, table],
    );
    return result.rows[0]?.owner ?? null;
  });
}

export async function countRows(
  connectionString: string,
  schema: string,
  table: string,
): Promise<number> {
  const qualified = `${quoteIdent(schema)}.${quoteIdent(table)}`;
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ count: number }>(
      `select count(*)::int as count from ${qualified}`,
    );
    return result.rows[0]?.count ?? 0;
  });
}

export async function maxVersion(
  connectionString: string,
  schema: string,
  table: string,
): Promise<number> {
  const qualified = `${quoteIdent(schema)}.${quoteIdent(table)}`;
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ version: number | null }>(
      `select max(version)::int as version from ${qualified}`,
    );
    return result.rows[0]?.version ?? 0;
  });
}

export async function createdByIds(
  connectionString: string,
  table: 'company' | 'branch',
): Promise<string[]> {
  const qualified = `org.${quoteIdent(table)}`;
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ created_by: string }>(
      `select created_by::text as created_by from ${qualified} order by created_by`,
    );
    return result.rows.map((row) => row.created_by);
  });
}

export async function tryProbeTruncate(connectionString: string): Promise<string | null> {
  return tryStatement(connectionString, 'truncate testing_probe.lot');
}

export async function insertLotAdmin(connectionString: string, row: ProbeLot): Promise<void> {
  await withPool(connectionString, async (pool) => {
    await pool.query(
      `insert into testing_probe.lot (id, tenant_id, branch_id, name) values ($1, $2, $3, $4)`,
      [row.id, row.tenantId, row.branchId, row.name],
    );
  });
}

export async function selectLotNames(connectionString: string): Promise<string[]> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ name: string }>(
      'select name from testing_probe.lot order by name',
    );
    return result.rows.map((row) => row.name);
  });
}

export async function insertLotAsApp(connectionString: string, row: ProbeLot): Promise<void> {
  await withPool(connectionString, async (pool) => {
    await pool.query(
      `insert into testing_probe.lot (id, tenant_id, branch_id, name) values ($1, $2, $3, $4)`,
      [row.id, row.tenantId, row.branchId, row.name],
    );
  });
}

export async function readLot(
  db: AppDatabase,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const result = await db.execute<{ id: string; name: string }>(
    sql`select id, name from testing_probe.lot where id = ${id}::uuid`,
  );
  return result.rows[0];
}

export async function readLotAdmin(
  connectionString: string,
  id: string,
): Promise<{ id: string; name: string } | null> {
  return withPool(connectionString, async (pool) => {
    const result = await pool.query<{ id: string; name: string }>(
      'select id, name from testing_probe.lot where id = $1',
      [id],
    );
    return result.rows[0] ?? null;
  });
}

export async function insertLot(db: AppDatabase, row: ProbeLot): Promise<void> {
  await db.execute(sql`
    insert into testing_probe.lot (id, tenant_id, branch_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.branchId}::uuid, ${row.name})
  `);
}

export async function updateLot(db: AppDatabase, id: string): Promise<number> {
  const result = await db.execute<{ id: string }>(
    sql`update testing_probe.lot set name = name || ' updated' where id = ${id}::uuid returning id`,
  );
  return result.rows.length;
}

export async function readWarehouse(
  db: AppDatabase,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const result = await db.execute<{ id: string; name: string }>(
    sql`select id, name from testing_probe.warehouse where id = ${id}::uuid`,
  );
  return result.rows[0];
}

export async function insertWarehouse(db: AppDatabase, row: ProbeWarehouse): Promise<void> {
  await db.execute(sql`
    insert into testing_probe.warehouse (id, tenant_id, company_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.companyId}::uuid, ${row.name})
  `);
}

export async function updateWarehouse(db: AppDatabase, id: string): Promise<number> {
  const result = await db.execute<{ id: string }>(
    sql`update testing_probe.warehouse set name = name || ' updated' where id = ${id}::uuid returning id`,
  );
  return result.rows.length;
}

export async function readMaterial(
  db: AppDatabase,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const result = await db.execute<{ id: string; name: string }>(
    sql`select id, name from testing_probe.material where id = ${id}::uuid`,
  );
  return result.rows[0];
}

export async function insertMaterial(db: AppDatabase, row: ProbeMaterial): Promise<void> {
  await db.execute(sql`
    insert into testing_probe.material (id, tenant_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.name})
  `);
}

export async function updateMaterial(db: AppDatabase, id: string): Promise<number> {
  const result = await db.execute<{ id: string }>(
    sql`update testing_probe.material set name = name || ' updated' where id = ${id}::uuid returning id`,
  );
  return result.rows.length;
}

export async function readLedger(
  db: AppDatabase,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const result = await db.execute<{ id: string; name: string }>(
    sql`select id, name from testing_probe.ledger where id = ${id}::uuid`,
  );
  return result.rows[0];
}

export async function insertLedger(db: AppDatabase, row: ProbeLedger): Promise<void> {
  await db.execute(sql`
    insert into testing_probe.ledger (id, tenant_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.name})
  `);
}

/** App role has no UPDATE on this table; the call must raise 42501. */
export async function attemptUpdateLedger(db: AppDatabase, id: string): Promise<unknown> {
  return db.execute(
    sql`update testing_probe.ledger set name = name || ' updated' where id = ${id}::uuid`,
  );
}

export async function branchNames(db: AppDatabase): Promise<string[]> {
  const result = await db.execute<{ name: string }>(sql`select name from org.branch order by name`);
  return result.rows.map((row) => row.name);
}

export async function insertAuditAdmin(
  connectionString: string,
  row: AuditProbeRow,
): Promise<void> {
  await withPool(connectionString, async (pool) => {
    await pool.query(
      `insert into audit.audit_entry (
         id, tenant_id, change_set_id, actor_type, actor_id, actor_label,
         module, entity, entity_id, action, field_name, after_value
       ) values (
         $1, $2, $3, 'user', $4, 'Corporate',
         'testing', 'probe', $5, 'insert', 'name', '"row"'::jsonb
       )`,
      [row.id, row.tenantId, row.changeSetId, row.actorId, row.entityId],
    );
  });
}

export async function insertAuditEntry(db: AppDatabase, row: AuditProbeRow): Promise<void> {
  await db.execute(sql`
    insert into audit.audit_entry (
      id, tenant_id, change_set_id, actor_type, actor_id, actor_label,
      module, entity, entity_id, action, field_name, after_value
    ) values (
      ${row.id}::uuid,
      ${row.tenantId}::uuid,
      ${row.changeSetId}::uuid,
      'user',
      ${row.actorId}::uuid,
      'Corporate',
      'testing',
      'probe',
      ${row.entityId}::uuid,
      'insert',
      'name',
      '"row"'::jsonb
    )
  `);
}

export async function updateAuditEntry(db: AppDatabase): Promise<void> {
  await db.execute(sql`update audit.audit_entry set actor_label = 'changed'`);
}

export async function deleteAuditEntry(db: AppDatabase): Promise<void> {
  await db.execute(sql`delete from audit.audit_entry`);
}

/** Superuser hits the append-only trigger (55000). The app role is rejected first (42501). */
export async function tryAuditMutation(
  connectionString: string,
  statement: 'update' | 'delete',
): Promise<string | null> {
  const text =
    statement === 'update'
      ? `update audit.audit_entry set actor_label = 'changed'`
      : 'delete from audit.audit_entry';
  return tryStatement(connectionString, text);
}

async function applyRls(
  client: PoolClient,
  schema: string,
  table: string,
  ownership: RowOwnership,
): Promise<void> {
  for (const statement of rowLevelSecuritySql({ schema, table, ownership }).split(BREAKPOINT)) {
    await client.query(statement);
  }
}

async function tryStatement(connectionString: string, text: string): Promise<string | null> {
  return withPool(connectionString, async (pool) => {
    try {
      await pool.query(text);
      return null;
    } catch (error) {
      return errorCode(error);
    }
  });
}

async function withAdmin(
  connectionString: string,
  run: (client: PoolClient) => Promise<void>,
): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  const client = await pool.connect();
  try {
    await run(client);
  } finally {
    client.release();
    await pool.end();
  }
}

async function withPool<T>(connectionString: string, run: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    return await run(pool);
  } finally {
    await pool.end();
  }
}

async function rollback(client: PoolClient): Promise<void> {
  try {
    await client.query('rollback');
  } catch {
    // The session is already aborting.
  }
}

function quoteIdent(value: string): string {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`Invalid Postgres identifier ${value}.`);
  }
  return escapeIdentifier(value);
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

export async function selectOne(db: AppDatabase): Promise<void> {
  await db.execute(sql`select 1`);
}
