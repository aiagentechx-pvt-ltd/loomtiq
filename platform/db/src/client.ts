import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { selectOne } from './ping.sql-escape';

export type AppDatabase = NodePgDatabase;

/**
 * SQLSTATE 57P01, "terminating connection due to administrator command".
 * `pg_terminate_backend` and `DROP DATABASE ... WITH (FORCE)` both produce it.
 */
const ADMIN_SHUTDOWN = '57P01';

const POOL_ERROR_LOG_PREFIX = '[platform-db] idle pool client error';

/** A request waits at most this long for a connection, so a down database fails fast instead of hanging. */
const CONNECTION_TIMEOUT_MS = 10_000;

/** A health check gives up sooner than a request, so the probe answers quickly. */
const PING_CONNECTION_TIMEOUT_MS = 2_000;

/** An idle connection closes after this long, so a database restart does not leave stale clients. */
const IDLE_TIMEOUT_MS = 30_000;

/**
 * An idle `pg` client emits `error` when an administrator kills its backend.
 * The pool forwards that event. With no listener, Node reports it as an
 * unhandled error after the work that used the pool has already finished.
 * Any other idle-client error (a network blip, a database restart) is logged
 * with its code and the process stays up; the pool drops that client and
 * connects again on the next query.
 */
export function ignoreAdminShutdown(pool: Pool): Pool {
  pool.on('error', (error: Error) => {
    if (isAdminShutdown(error)) {
      return;
    }
    process.stderr.write(`${POOL_ERROR_LOG_PREFIX} code=${errorCode(error)} message=${error.message}
`);
  });
  return pool;
}

export function createPool(connectionString: string, max = 10): Pool {
  return ignoreAdminShutdown(
    new Pool({
      connectionString,
      max,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
    }),
  );
}

export function createDatabase(pool: Pool): AppDatabase {
  return drizzle(pool);
}

/** One small pool for health checks. A host creates it once and pings on it any number of times. */
export function createProbePool(connectionString: string): Pool {
  return ignoreAdminShutdown(
    new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: PING_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
    }),
  );
}

/** Never throws and leaves the pool open, so the next ping reuses its connection. */
export async function pingPool(pool: Pool): Promise<boolean> {
  try {
    return await selectOne(createDatabase(pool));
  } catch {
    return false;
  }
}

export async function pingDatabase(connectionString: string): Promise<boolean> {
  const pool = createProbePool(connectionString);
  try {
    return await pingPool(pool);
  } finally {
    await pool.end();
  }
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String(error.code);
  }
  return 'unknown';
}

function isAdminShutdown(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    if ('code' in current && current.code === ADMIN_SHUTDOWN) {
      return true;
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return false;
}
