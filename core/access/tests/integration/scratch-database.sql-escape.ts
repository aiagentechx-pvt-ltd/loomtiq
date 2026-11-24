import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import { ignoreAdminShutdown } from '@loomtiq/db';

/** Names a scratch database may use. The shared test databases are never touched. */
const SCRATCH = /^loomtiq_access_[a-z0-9_]+_scratch$/;
const MIGRATOR = /^loomtiq_access_[a-z0-9_]+_migrator$/;

export function scratchDatabaseUrl(base: string, database: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  return url.toString();
}

export async function recreateScratchDatabase(maintenanceUrl: string, name: string): Promise<void> {
  assertScratch(name);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  const ident = escapeIdentifier(name);
  try {
    await pool.query(`drop database if exists ${ident} with (force)`);
    await pool.query(`create database ${ident}`);
  } finally {
    await pool.end();
  }
}

export async function dropScratchDatabase(maintenanceUrl: string, name: string): Promise<void> {
  assertScratch(name);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  try {
    await pool.query(`drop database if exists ${escapeIdentifier(name)} with (force)`);
  } finally {
    await pool.end();
  }
}

/** A login role that is not a superuser and may become `access_owner`, like the real migrator. */
export async function createMigratorRole(
  maintenanceUrl: string,
  role: string,
  password: string,
): Promise<void> {
  assertMigrator(role);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  try {
    await pool.query(`drop role if exists ${escapeIdentifier(role)}`);
    await pool.query(
      `create role ${escapeIdentifier(role)} login nosuperuser nobypassrls password ${escapeLiteral(password)}`,
    );
    await pool.query(`grant access_owner to ${escapeIdentifier(role)}`);
  } finally {
    await pool.end();
  }
}

export async function dropMigratorRole(maintenanceUrl: string, role: string): Promise<void> {
  assertMigrator(role);
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  try {
    await pool.query(`drop role if exists ${escapeIdentifier(role)}`);
  } finally {
    await pool.end();
  }
}

/** Plants users with no employee code, as they stood after migration 0002. The superuser skips RLS. */
export async function plantUsers(
  url: string,
  rows: readonly { id: string; tenantId: string; email: string }[],
): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    for (const row of rows) {
      await pool.query(
        `insert into access.app_user (id, tenant_id, created_by, updated_by, email, display_name)
         values ($1, $2, $1, $1, $3, $3)`,
        [row.id, row.tenantId, row.email],
      );
    }
  } finally {
    await pool.end();
  }
}

/**
 * Applies the statements in one transaction after `set local role access_owner`, the way
 * `applyMigration` in `@loomtiq/db` does. The connecting user must not be a superuser.
 */
export async function applyAsAccessOwner(
  url: string,
  statements: readonly string[],
): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('set local role "access_owner"');
    for (const statement of statements) {
      await client.query(statement);
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

/** Plants users that have a code, and their browser sessions, as they stood after migration 0004. */
export async function plantSignedInUsers(
  url: string,
  rows: readonly { id: string; tenantId: string; sessions: readonly string[] }[],
): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    for (const row of rows) {
      await pool.query(
        `insert into access.app_user
           (id, tenant_id, created_by, updated_by, email, display_name, employee_code, employee_code_key)
         values ($1, $2, $1, $1, null, $3, $3, $3)`,
        [row.id, row.tenantId, row.id],
      );
      for (const at of row.sessions) {
        await pool.query(
          `insert into access.browser_session
             (id, tenant_id, created_by, updated_by, created_at, user_id, refresh_token_seal, id_token_seal, access_expires_at)
           values (gen_random_uuid(), $1, $2, $2, $3, $2, 's', 's', now())`,
          [row.tenantId, row.id, at],
        );
      }
    }
  } finally {
    await pool.end();
  }
}

export async function readLastSignIns(url: string): Promise<Map<string, string | null>> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    const result = await pool.query<{ id: string; at: Date | null }>(
      'select id, last_sign_in_at as at from access.app_user',
    );
    return new Map(result.rows.map((row) => [row.id, row.at ? row.at.toISOString() : null]));
  } finally {
    await pool.end();
  }
}

export async function tableIsForced(url: string, table: string): Promise<boolean> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    const result = await pool.query<{ forced: boolean }>(
      `select relforcerowsecurity as forced from pg_class where oid = $1::regclass`,
      [`access.${table}`],
    );
    return result.rows[0]?.forced ?? false;
  } finally {
    await pool.end();
  }
}

export interface BackfilledUser {
  id: string;
  tenantId: string;
  employeeCode: string | null;
  employeeCodeKey: string | null;
}

/** Every user row, read as the superuser so that row-level security hides none. */
export async function readUsers(url: string): Promise<BackfilledUser[]> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    const result = await pool.query<BackfilledUser>(
      `select id, tenant_id as "tenantId", employee_code as "employeeCode", employee_code_key as "employeeCodeKey"
       from access.app_user order by id`,
    );
    return result.rows;
  } finally {
    await pool.end();
  }
}

export async function userTableIsForced(url: string): Promise<boolean> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    const result = await pool.query<{ forced: boolean }>(
      `select relforcerowsecurity as forced from pg_class where oid = 'access.app_user'::regclass`,
    );
    return result.rows[0]?.forced ?? false;
  } finally {
    await pool.end();
  }
}

function assertScratch(name: string): void {
  if (!SCRATCH.test(name)) {
    throw new Error(`${name} is not a scratch database name.`);
  }
}

function assertMigrator(role: string): void {
  if (!MIGRATOR.test(role)) {
    throw new Error(`${role} is not a scratch migrator role name.`);
  }
}
