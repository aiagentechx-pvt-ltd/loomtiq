import { escapeIdentifier, escapeLiteral, Pool, type PoolClient } from 'pg';
import { ignoreAdminShutdown } from './client';
import { assertPostgresIdentifier, migrationOwnerRole } from './identifiers';
import {
  APP_ROLE,
  APP_ROLE_TIMEOUTS,
  MIGRATION_LOCK_KEY,
  MIGRATION_TABLE,
  ROLE_SETUP_LOCK_DATABASE,
  ROLE_SETUP_LOCK_KEY,
} from './roles';

export async function lockMigrations(client: PoolClient): Promise<void> {
  await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
}

export async function unlockMigrations(client: PoolClient): Promise<void> {
  await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
}

function isDuplicateRole(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '42710';
}

/**
 * Hold ROLE_SETUP_LOCK_KEY on the postgres database while `run` changes roles.
 * Callers keep their own connection for the SQL. The lock session is separate
 * because an advisory lock on the target database would not block a migrator
 * connected to a different database.
 */
export async function withRoleSetupLock<T>(
  migrationUrl: string,
  run: () => Promise<T>,
): Promise<T> {
  const lockUrl = new URL(migrationUrl);
  lockUrl.pathname = `/${ROLE_SETUP_LOCK_DATABASE}`;
  const pool = ignoreAdminShutdown(new Pool({ connectionString: lockUrl.toString(), max: 1 }));
  try {
    const client = await pool.connect();
    try {
      await client.query('select pg_advisory_lock($1)', [ROLE_SETUP_LOCK_KEY]);
      return await run();
    } finally {
      try {
        await client.query('select pg_advisory_unlock($1)', [ROLE_SETUP_LOCK_KEY]);
      } catch {
        // Disconnecting releases the session advisory lock.
      }
      client.release();
    }
  } finally {
    await pool.end();
  }
}

/** Create is not idempotent under two migrators. Duplicate (42710) falls through to alter. */
async function createRoleIfNeeded(
  client: PoolClient,
  roleName: string,
  attributes: string,
): Promise<void> {
  const role = escapeIdentifier(roleName);
  try {
    await client.query(`create role ${role} with ${attributes}`);
  } catch (error) {
    if (!isDuplicateRole(error)) {
      throw error;
    }
  }
  await client.query(`alter role ${role} with ${attributes}`);
}

export async function ensureAppRole(client: PoolClient, password: string): Promise<void> {
  const role = escapeIdentifier(APP_ROLE);
  const secret = escapeLiteral(password);
  const attributes = `login nosuperuser nocreatedb nocreaterole noinherit noreplication password ${secret}`;
  await createRoleIfNeeded(client, APP_ROLE, attributes);
  await client.query(
    `alter role ${role} set statement_timeout = ${escapeLiteral(APP_ROLE_TIMEOUTS.statement_timeout)}`,
  );
  await client.query(
    `alter role ${role} set lock_timeout = ${escapeLiteral(APP_ROLE_TIMEOUTS.lock_timeout)}`,
  );
  await client.query(
    `alter role ${role} set idle_in_transaction_session_timeout = ${escapeLiteral(APP_ROLE_TIMEOUTS.idle_in_transaction_session_timeout)}`,
  );
}

export async function revokePublicCreate(client: PoolClient): Promise<void> {
  const result = await client.query<{ name: string }>('select current_database() as name');
  const name = result.rows[0]?.name;
  if (!name) {
    throw new Error('current_database() returned no name.');
  }
  assertPostgresIdentifier(name, 'database');
  await client.query(`revoke create on database ${escapeIdentifier(name)} from public`);
}

export async function ensureModuleOwnership(client: PoolClient, schema: string): Promise<void> {
  const ownerName = migrationOwnerRole(schema);
  const owner = escapeIdentifier(ownerName);
  const ident = escapeIdentifier(schema);
  await createRoleIfNeeded(
    client,
    ownerName,
    'nologin nosuperuser nocreatedb nocreaterole noinherit noreplication',
  );
  await client.query(`grant ${owner} to current_user`);
  await client.query(`create schema if not exists ${ident} authorization ${owner}`);
  await client.query(`alter schema ${ident} owner to ${owner}`);
  await client.query(`grant usage on schema ${ident} to ${escapeIdentifier(APP_ROLE)}`);
  await client.query(`revoke create on schema ${ident} from ${escapeIdentifier(APP_ROLE)}`);
  await client.query(
    `alter default privileges for role ${owner} in schema ${ident} grant select, insert, update, delete on tables to ${escapeIdentifier(APP_ROLE)}`,
  );
  await client.query(
    `alter default privileges for role ${owner} in schema ${ident} grant usage, select on sequences to ${escapeIdentifier(APP_ROLE)}`,
  );
}

export async function ensureMigrationTable(client: PoolClient, schema: string): Promise<void> {
  const owner = escapeIdentifier(migrationOwnerRole(schema));
  const table = `${escapeIdentifier(schema)}.${escapeIdentifier(MIGRATION_TABLE)}`;
  await client.query('begin');
  try {
    await client.query(`set local role ${owner}`);
    await client.query(`
      create table if not exists ${table} (
        id bigint generated always as identity primary key,
        tag text not null unique,
        hash text not null,
        applied_at timestamptz not null default now()
      )
    `);
    await client.query('commit');
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

export async function grantAppDml(client: PoolClient, schema: string): Promise<void> {
  const ident = escapeIdentifier(schema);
  const app = escapeIdentifier(APP_ROLE);
  const table = `${ident}.${escapeIdentifier(MIGRATION_TABLE)}`;
  await client.query(
    `grant select, insert, update, delete on all tables in schema ${ident} to ${app}`,
  );
  await client.query(`grant usage, select on all sequences in schema ${ident} to ${app}`);
  await client.query(`revoke all on table ${table} from ${app}`);
}

export async function readAppliedMigrations(
  client: PoolClient,
  schema: string,
): Promise<Array<{ tag: string; hash: string }>> {
  const table = `${escapeIdentifier(schema)}.${escapeIdentifier(MIGRATION_TABLE)}`;
  const result = await client.query<{ tag: string; hash: string }>(
    `select tag, hash from ${table} order by id`,
  );
  return result.rows;
}

export async function applyMigration(
  client: PoolClient,
  migration: {
    schema: string;
    ownerRole: string;
    statements: readonly string[];
    tag: string;
    hash: string;
  },
): Promise<void> {
  const table = `${escapeIdentifier(migration.schema)}.${escapeIdentifier(MIGRATION_TABLE)}`;
  const owner = escapeIdentifier(migration.ownerRole);
  await client.query('begin');
  try {
    await client.query(`set local role ${owner}`);
    for (const statement of migration.statements) {
      await client.query(statement);
    }
    await client.query(`insert into ${table} (tag, hash) values ($1, $2)`, [
      migration.tag,
      migration.hash,
    ]);
    await client.query('commit');
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('rollback');
  } catch {
    // The session rollback is the failure path. Closing the connection rolls back too.
  }
}
