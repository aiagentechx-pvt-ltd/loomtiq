import { sql } from 'drizzle-orm';
import { Client, escapeIdentifier, Pool } from 'pg';
import { ignoreAdminShutdown, type AppDatabase } from '@loomtiq/db';

export async function recreateDatabase(maintenanceUrl: string, name: string): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  const ident = escapeIdentifier(name);
  try {
    await pool.query(`drop database if exists ${ident} with (force)`);
    await pool.query(`create database ${ident}`);
  } finally {
    await pool.end();
  }
}

export function postgresCode(error: unknown): string | null {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if ('code' in current && typeof current.code === 'string' && /^\d{5}$/.test(current.code)) {
      return current.code;
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return null;
}

export interface ScopeSeed {
  lots: Array<{ id: string; tenantId: string; branchId: string; name: string }>;
  warehouses: Array<{ id: string; tenantId: string; companyId: string; name: string }>;
  materials: Array<{ id: string; tenantId: string; name: string }>;
}

export async function seedScopeRows(connectionString: string, seed: ScopeSeed): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    for (const row of seed.lots) {
      await pool.query(
        'insert into rls_probe.lot (id, tenant_id, branch_id, name) values ($1, $2, $3, $4)',
        [row.id, row.tenantId, row.branchId, row.name],
      );
    }
    for (const row of seed.warehouses) {
      await pool.query(
        'insert into rls_probe.warehouse (id, tenant_id, company_id, name) values ($1, $2, $3, $4)',
        [row.id, row.tenantId, row.companyId, row.name],
      );
    }
    for (const row of seed.materials) {
      await pool.query('insert into rls_probe.material (id, tenant_id, name) values ($1, $2, $3)', [
        row.id,
        row.tenantId,
        row.name,
      ]);
    }
  } finally {
    await pool.end();
  }
}

export async function lotNameAsOwner(connectionString: string, id: string): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const result = await pool.query<{ name: string }>(
      'select name from rls_probe.lot where id = $1',
      [id],
    );
    return result.rows[0]?.name ?? null;
  } finally {
    await pool.end();
  }
}

export async function dropUnprotectedTables(connectionString: string): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    await pool.query('drop table rls_probe.leaked, rls_probe.unforced, rls_probe.wide_open');
  } finally {
    await pool.end();
  }
}

export async function lotNames(db: AppDatabase): Promise<string[]> {
  const result = await db.execute<{ name: string }>(
    sql`select name from rls_probe.lot order by name`,
  );
  return result.rows.map((row) => row.name);
}

export async function warehouseNames(db: AppDatabase): Promise<string[]> {
  const result = await db.execute<{ name: string }>(
    sql`select name from rls_probe.warehouse order by name`,
  );
  return result.rows.map((row) => row.name);
}

export async function materialNames(db: AppDatabase): Promise<string[]> {
  const result = await db.execute<{ name: string }>(
    sql`select name from rls_probe.material order by name`,
  );
  return result.rows.map((row) => row.name);
}

export async function lotById(
  db: AppDatabase,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const result = await db.execute<{ id: string; name: string }>(
    sql`select id, name from rls_probe.lot where id = ${id}::uuid`,
  );
  return result.rows[0];
}

export async function insertLot(
  db: AppDatabase,
  row: { id: string; tenantId: string; branchId: string; name: string },
): Promise<void> {
  await db.execute(sql`
    insert into rls_probe.lot (id, tenant_id, branch_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.branchId}::uuid, ${row.name})
  `);
}

export async function renameLot(db: AppDatabase, id: string, name: string): Promise<number> {
  const result = await db.execute<{ id: string }>(
    sql`update rls_probe.lot set name = ${name} where id = ${id}::uuid returning id`,
  );
  return result.rows.length;
}

/** Inserts the lot, or renames the one that has its id. */
export async function upsertLot(
  db: AppDatabase,
  row: { id: string; tenantId: string; branchId: string; name: string },
): Promise<void> {
  await db.execute(sql`
    insert into rls_probe.lot (id, tenant_id, branch_id, name)
    values (${row.id}::uuid, ${row.tenantId}::uuid, ${row.branchId}::uuid, ${row.name})
    on conflict (id) do update set name = excluded.name
  `);
}

export async function moveLot(db: AppDatabase, id: string, branchId: string): Promise<void> {
  await db.execute(
    sql`update rls_probe.lot set branch_id = ${branchId}::uuid where id = ${id}::uuid`,
  );
}

export async function deleteLot(db: AppDatabase, id: string): Promise<number> {
  const result = await db.execute<{ id: string }>(
    sql`delete from rls_probe.lot where id = ${id}::uuid returning id`,
  );
  return result.rows.length;
}

export interface SessionScope {
  readonly tenantId: string;
  readonly branchIds: readonly string[];
}

/**
 * Runs one prepared statement for each scope in turn, on one connection, and returns the lot names
 * each run saw. The scopes of one inner list share a transaction. PostgreSQL is told to plan the
 * statement once for all runs, so a scope kept in the plan would show.
 */
export async function lotNamesOfOnePlan(
  appUrl: string,
  transactions: readonly (readonly SessionScope[])[],
): Promise<string[][]> {
  const client = new Client({ connectionString: appUrl });
  await client.connect();
  try {
    await client.query('set plan_cache_mode = force_generic_plan');
    const seen: string[][] = [];
    for (const scopes of transactions) {
      await client.query('begin');
      for (const { tenantId, branchIds } of scopes) {
        await client.query(
          "select set_config('app.tenant_id', $1, true), set_config('app.branch_ids', $2, true)",
          [tenantId, branchIds.join(',')],
        );
        const { rows } = await client.query<{ name: string }>({
          name: 'lot_names',
          text: 'select name from rls_probe.lot order by name',
        });
        seen.push(rows.map((row) => row.name));
      }
      await client.query('commit');
    }
    return seen;
  } finally {
    await client.end();
  }
}
