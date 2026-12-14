import { eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import type { SeededUser, TestDatabase } from '@loomtiq/testing';
import type { Pool } from 'pg';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance, location } from '../../infra/schema';
import { availableOwnKey, writeStamp } from './stock-seed';

const numberSeries = pgSchema('numbering').table('number_series', {
  id: uuid('id').notNull(),
  documentType: text('document_type').notNull(),
});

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

async function holdUntilReleased(
  database: TestDatabase,
  user: SeededUser,
  work: (tx: AppDatabase) => Promise<void>,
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
      await work(tx);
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

/** Holds the stock_count number series row so an opening waits after it has locked places and balances. */
export function holdStockCountSeries(
  database: TestDatabase,
  user: SeededUser,
): Promise<HeldPlaceLock> {
  return holdUntilReleased(database, user, async (tx) => {
    await tx
      .select({ id: numberSeries.id })
      .from(numberSeries)
      .where(eq(numberSeries.documentType, 'stock_count'))
      .for('update');
  });
}

/** Changes a balance row and holds it until release, as a transfer that has not committed. */
export function holdChangedBalance(
  database: TestDatabase,
  user: SeededUser,
  change: { stockKeyId: string; qtyBase: string },
): Promise<HeldPlaceLock> {
  return holdUntilReleased(database, user, async (tx) => {
    await tx
      .update(balance)
      .set({ qtyBase: change.qtyBase })
      .where(eq(balance.stockKeyId, change.stockKeyId));
  });
}

/** Holds one balance row with FOR UPDATE until release. */
export function holdBalanceForUpdate(
  database: TestDatabase,
  user: SeededUser,
  stockKeyId: string,
): Promise<HeldPlaceLock> {
  return holdUntilReleased(database, user, async (tx) => {
    await tx
      .select({ stockKeyId: balance.stockKeyId })
      .from(balance)
      .where(eq(balance.stockKeyId, stockKeyId))
      .for('update');
  });
}

/** Inserts a stock key and its balance at a place and holds them, as a transfer that created the key. */
export function holdNewKeyAtPlace(
  database: TestDatabase,
  user: SeededUser,
  input: { branchId: string; itemId: string; locationId: string; qtyBase: string },
): Promise<HeldPlaceLock> {
  return holdUntilReleased(database, user, async (tx) => {
    const key = await internStockKey(
      tx,
      writeStamp(user),
      availableOwnKey({
        branchId: input.branchId,
        itemId: input.itemId,
        locationId: input.locationId,
      }),
    );
    await tx.insert(balance).values({
      tenantId: user.tenantId,
      branchId: input.branchId,
      stockKeyId: key.id,
      stripe: 0,
      qtyBase: input.qtyBase,
      reservedBase: '0',
      createdBy: user.id,
      updatedBy: user.id,
      createdAt: new Date(),
      updatedAt: new Date(),
      version: 1,
    });
  });
}

/** True when this connection can take the balance row at once. */
export async function lockBalanceNowait(
  database: TestDatabase,
  user: SeededUser,
  stockKeyId: string,
): Promise<boolean> {
  const pool = createPool(database.appUrl, 1);
  const db = createDatabase(pool);
  try {
    await withScopedTransaction(
      db,
      { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      database.resolver,
      async (tx) => {
        await tx
          .select({ stockKeyId: balance.stockKeyId })
          .from(balance)
          .where(eq(balance.stockKeyId, stockKeyId))
          .for('update', { noWait: true });
      },
    );
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}

/** Holds `select … for update` on one place row until `release` runs, as an opening does. */
export function holdPlaceForUpdate(
  database: TestDatabase,
  user: SeededUser,
  locationId: string,
): Promise<HeldPlaceLock> {
  return holdUntilReleased(database, user, async (tx) => {
    await tx
      .select({ id: location.id })
      .from(location)
      .where(eq(location.id, locationId))
      .for('update');
  });
}
