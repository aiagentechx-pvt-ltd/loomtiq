import { ignoreAdminShutdown } from '@loomtiq/db';
import { escapeIdentifier, Pool, type PoolClient } from 'pg';

/**
 * Advisory lock for the shared template database, taken on the `postgres` database.
 * Distinct from platform/db 872127 (per-database migration lock) and 872128 (role setup).
 */
export const TESTING_LOCK_KEY = 872_133;

/** The template without a lane. A lane adds `_<lane>`; read the name through `templateDatabaseName`. */
export const TEMPLATE_DATABASE = 'loomtiq_testing_template';

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const LANE = /^[a-z0-9]{1,8}$/;
const LANE_VARIABLE = 'LOOMTIQ_DB_LANE';
const LANE_TEMPLATE = new RegExp(`^${TEMPLATE_DATABASE}(_[a-z0-9]{1,8})?$`);

/** `loomtiq` is the CI service database. */
const PROTECTED_NAMES = new Set(['loomtiq', 'postgres']);

/** Databases this harness must never drop or truncate: `loomtiq` and every lane's template. */
export function isProtectedDatabase(name: string): boolean {
  return PROTECTED_NAMES.has(name) || LANE_TEMPLATE.test(name);
}

/** The optional lane that gives one worktree its own databases. Unset: no lane. */
function laneOf(env: NodeJS.ProcessEnv): string | null {
  const lane = env[LANE_VARIABLE];
  if (lane === undefined) {
    return null;
  }
  if (!LANE.test(lane)) {
    throw new Error(`${LANE_VARIABLE} is 1 to 8 lowercase letters or digits, got "${lane}".`);
  }
  return lane;
}

export function templateDatabaseName(env: NodeJS.ProcessEnv = process.env): string {
  const lane = laneOf(env);
  return lane === null ? TEMPLATE_DATABASE : `${TEMPLATE_DATABASE}_${lane}`;
}

export function databaseUrl(
  base: string,
  database: string,
  username?: string,
  password?: string,
): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  if (username !== undefined) {
    url.username = username;
  }
  if (password !== undefined) {
    url.password = password;
  }
  return url.toString();
}

/** One database per Nx project and vitest worker, so parallel projects do not share rows. */
export function workerDatabaseName(env: NodeJS.ProcessEnv = process.env): string {
  const project = (env.NX_TASK_TARGET_PROJECT ?? 'platform_testing')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^[^a-z_]/, '_');
  const poolDigits = (env.VITEST_POOL_ID ?? '1').replace(/\D/g, '');
  const pool = poolDigits.length > 0 ? poolDigits : '1';
  const suffix = `_w${pool}`;
  const lane = laneOf(env);
  const lanePart = lane === null ? '' : `${lane}_`;
  let name = `loomtiq_testing_${lanePart}${project}${suffix}`;
  if (name.length > 63) {
    const prefix = `lq_test_${lanePart}`;
    const room = 63 - prefix.length - suffix.length;
    if (room < 1) {
      throw new Error(`Invalid test database name for pool ${pool}.`);
    }
    name = `${prefix}${project.slice(0, room).replace(/_+$/g, '')}${suffix}`;
  }
  if (!IDENTIFIER.test(name) || isProtectedDatabase(name)) {
    throw new Error(`Invalid test database name ${name}.`);
  }
  return name;
}

/**
 * Hold TESTING_LOCK_KEY while `run` creates or clones databases.
 * The connection stays in autocommit: CREATE DATABASE cannot run inside a transaction.
 */
export async function withTestingLock<T>(
  adminUrl: string,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = ignoreAdminShutdown(
    new Pool({ connectionString: databaseUrl(adminUrl, 'postgres'), max: 1 }),
  );
  const client = await pool.connect();
  let locked = false;
  try {
    await client.query('select pg_advisory_lock($1)', [TESTING_LOCK_KEY]);
    locked = true;
    return await run(client);
  } finally {
    if (locked) {
      try {
        await client.query('select pg_advisory_unlock($1)', [TESTING_LOCK_KEY]);
      } catch {
        // Disconnecting releases the session advisory lock.
      }
    }
    client.release();
    await pool.end();
  }
}

export async function ensureTemplateDatabase(client: PoolClient): Promise<void> {
  const template = templateDatabaseName();
  const existing = await client.query<{ exists: boolean }>(
    'select exists(select 1 from pg_database where datname = $1) as exists',
    [template],
  );
  if (existing.rows[0]?.exists === true) {
    return;
  }
  await client.query(`create database ${escapeIdentifier(template)}`);
}

export async function recreateWorkerDatabase(client: PoolClient, worker: string): Promise<void> {
  if (!IDENTIFIER.test(worker) || isProtectedDatabase(worker)) {
    throw new Error(`Invalid worker database ${worker}.`);
  }
  const template = templateDatabaseName();
  await terminateConnections(client, template);
  await terminateConnections(client, worker);
  const workerIdent = escapeIdentifier(worker);
  await client.query(`drop database if exists ${workerIdent} with (force)`);
  await client.query(`create database ${workerIdent} template ${escapeIdentifier(template)}`);
}

/**
 * Clear every application table as the migration superuser.
 * `schema_migration` stays so the clone does not need another migrate.
 * Append-only triggers (audit.audit_entry) reject TRUNCATE for every role.
 * `session_replication_role = replica` skips those triggers for this transaction only.
 */
export async function truncateApplicationData(adminUrl: string): Promise<void> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString: adminUrl, max: 1 }));
  const client = await pool.connect();
  try {
    const current = await client.query<{ name: string }>('select current_database() as name');
    const database = current.rows[0]?.name;
    if (!database || isProtectedDatabase(database)) {
      throw new Error(`Refusing to truncate database ${database ?? '(unknown)'}.`);
    }
    const tables = await client.query<{ schema: string; name: string }>(
      `select n.nspname as schema, c.relname as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'r'
         and n.nspname not like 'pg_%'
         and n.nspname <> 'information_schema'
         and c.relname <> 'schema_migration'
       order by n.nspname, c.relname`,
    );
    if (tables.rows.length === 0) {
      return;
    }
    const list = tables.rows
      .map((row) => `${quoteIdent(row.schema)}.${quoteIdent(row.name)}`)
      .join(', ');
    await client.query('begin');
    try {
      await client.query('set local session_replication_role = replica');
      await client.query(`truncate table ${list} cascade`);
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

async function terminateConnections(client: PoolClient, database: string): Promise<void> {
  await client.query(
    `select pg_terminate_backend(pid)
     from pg_stat_activity
     where datname = $1 and pid <> pg_backend_pid()`,
    [database],
  );
}

function quoteIdent(value: string): string {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`Invalid Postgres identifier ${value}.`);
  }
  return escapeIdentifier(value);
}
