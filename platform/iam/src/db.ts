import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { iamTables } from './schema.js';

/** Connections the IAM pool opens at most. */
export const DEFAULT_POOL_MAX = 10;

/** A request waits at most this long for a connection, so a busy or down database fails fast instead of hanging. */
export const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;

/** An idle connection closes after this long (the `pg` default). */
export const DEFAULT_IDLE_TIMEOUT_MS = 10_000;

export type IamPoolSettings = {
  max: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
};

export const DEFAULT_POOL_SETTINGS: IamPoolSettings = {
  max: DEFAULT_POOL_MAX,
  connectionTimeoutMs: DEFAULT_CONNECTION_TIMEOUT_MS,
  idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
};

/** Names the pool in the log line, so an operator can tell it from the product's pool. */
const POOL_NAME = 'iam';

/**
 * An idle `pg` client emits `error` on the pool when the database restarts or the network drops.
 * With no listener Node reports it as an unhandled error and the process exits. The pool drops
 * that client and connects again on the next query. The log line never holds the connection string.
 */
function logIdleClientErrors(pool: Pool): void {
  pool.on('error', (error: Error) => {
    process.stderr.write(`[${POOL_NAME}] idle pool client error message=${error.message}\n`);
  });
}

export function createDatabase(
  connectionString: string,
  settings: IamPoolSettings = DEFAULT_POOL_SETTINGS,
) {
  const pool = new Pool({
    connectionString,
    max: settings.max,
    connectionTimeoutMillis: settings.connectionTimeoutMs,
    idleTimeoutMillis: settings.idleTimeoutMs,
  });
  logIdleClientErrors(pool);
  const db = drizzle(pool, { schema: iamTables });
  return { pool, db };
}

export type IamDatabase = ReturnType<typeof createDatabase>['db'];
