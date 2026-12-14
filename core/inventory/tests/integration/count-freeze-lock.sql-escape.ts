import { eq } from 'drizzle-orm';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import type { SeededUser, TestDatabase } from '@loomtiq/testing';
import type { Pool } from 'pg';
import { location } from '../../infra/schema';

const LOCK_TIMEOUT = '200ms';

export interface HeldPlaceLock {
  release(): Promise<void>;
}

/** A posting pool whose sessions give up a lock wait after 200 ms. */
export function postingPoolWithShortLockTimeout(appUrl: string): {
  pool: Pool;
  db: AppDatabase;
} {
  const pool = createPool(appUrl, 1);
  return { pool, db: createDatabase(pool) };
}

/** Sets the session lock wait to 200 ms on the pool's one connection. */
export async function applyShortLockTimeout(pool: Pool): Promise<void> {
  await pool.query(`select set_config('lock_timeout', '${LOCK_TIMEOUT}', false)`);
}

/** Holds `select … for update` on one place row until `release` runs, as an opening does. */
export async function holdPlaceForUpdate(
  database: TestDatabase,
  user: SeededUser,
  locationId: string,
): Promise<HeldPlaceLock> {
  const pool = createPool(database.appUrl, 1);
  const db = createDatabase(pool);
  let releaseHold: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  let locked: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const running = withScopedTransaction(
    db,
    { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    database.resolver,
    async (tx) => {
      await tx
        .select({ id: location.id })
        .from(location)
        .where(eq(location.id, locationId))
        .for('update');
      locked();
      await held;
    },
  );
  await Promise.race([ready, running]);
  return {
    async release() {
      releaseHold?.();
      await running;
      await pool.end();
    },
  };
}
