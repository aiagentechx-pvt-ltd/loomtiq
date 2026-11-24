import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { selectOne } from './ping.sql-escape';

export type AppDatabase = NodePgDatabase;

/**
 * SQLSTATE 57P01, "terminating connection due to administrator command".
 * `pg_terminate_backend` and `DROP DATABASE ... WITH (FORCE)` both produce it.
 */
const ADMIN_SHUTDOWN = '57P01';

/**
 * An idle `pg` client emits `error` when an administrator kills its backend.
 * The pool forwards that event. With no listener, Node reports it as an
 * unhandled error after the work that used the pool has already finished.
 * Other idle-client errors stay fatal.
 */
export function ignoreAdminShutdown(pool: Pool): Pool {
  pool.on('error', (error: Error) => {
    if (isAdminShutdown(error)) {
      return;
    }
    throw error;
  });
  return pool;
}

export function createPool(connectionString: string, max = 10): Pool {
  return ignoreAdminShutdown(new Pool({ connectionString, max }));
}

export function createDatabase(pool: Pool): AppDatabase {
  return drizzle(pool);
}

export async function pingDatabase(connectionString: string): Promise<boolean> {
  const pool = ignoreAdminShutdown(
    new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 2_000,
    }),
  );
  try {
    return await selectOne(drizzle(pool));
  } catch {
    return false;
  } finally {
    await pool.end();
  }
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
