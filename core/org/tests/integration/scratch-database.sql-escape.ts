import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import { ignoreAdminShutdown } from '@loomtiq/db';

/** Names a scratch database may use. The shared test databases are never touched. */
const SCRATCH = /^loomtiq_org_[a-z0-9_]+_scratch$/;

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

/** Run SQL statements one after another on one connection as the user in the URL. */
export async function runStatements(url: string, statements: readonly string[]): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    for (const statement of statements) {
      await pool.query(statement);
    }
  } finally {
    await pool.end();
  }
}

/** A login role that is not a superuser and may become the schema owner role, like the real migrator. */
export async function createMigratorRole(
  maintenanceUrl: string,
  role: string,
  password: string,
  ownerRole: string,
): Promise<void> {
  if (!/^loomtiq_org_[a-z0-9_]+_migrator$/.test(role) || !/^[a-z_]+$/.test(ownerRole)) {
    throw new Error(`${role} is not a scratch migrator role name.`);
  }
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  try {
    await pool.query(`drop role if exists ${escapeIdentifier(role)}`);
    await pool.query(
      `create role ${escapeIdentifier(role)} login nosuperuser nobypassrls password ${escapeLiteral(password)}`,
    );
    await pool.query(`grant ${escapeIdentifier(ownerRole)} to ${escapeIdentifier(role)}`);
  } finally {
    await pool.end();
  }
}

export async function dropMigratorRole(maintenanceUrl: string, role: string): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: maintenanceUrl, max: 1 }));
  try {
    await pool.query(`drop owned by ${escapeIdentifier(role)}`);
    await pool.query(`drop role if exists ${escapeIdentifier(role)}`);
  } finally {
    await pool.end();
  }
}

/**
 * Run statements in one transaction as `role` after `set local role owner`, the way the migration
 * runner applies a migration. The connecting user must not be a superuser.
 */
export async function runAsOwner(
  url: string,
  owner: string,
  statements: readonly string[],
): Promise<void> {
  if (!/^[a-z_]+$/.test(owner)) {
    throw new Error(`${owner} is not a role name.`);
  }
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`set local role ${escapeIdentifier(owner)}`);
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

/** The org tables that have FORCE ROW LEVEL SECURITY on, sorted. */
export async function forcedTables(url: string): Promise<string[]> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: url, max: 1 }));
  try {
    const result = await pool.query<{ relname: string }>(
      `select relname from pg_class where relnamespace = 'org'::regnamespace and relforcerowsecurity and relname in ('company', 'branch', 'unit', 'unit_link') order by relname`,
    );
    return result.rows.map((row) => row.relname);
  } finally {
    await pool.end();
  }
}

function assertScratch(name: string): void {
  if (!SCRATCH.test(name)) {
    throw new Error(`${name} is not a scratch database name.`);
  }
}
