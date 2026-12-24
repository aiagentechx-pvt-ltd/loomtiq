import type { Provider } from '@nestjs/common';
import { createDatabase, createPool, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { documentCommandTypes } from '@loomtiq/purchasing';
import { COMMAND_RECEIPT_RETENTION_DAYS, pruneReceiptBatch } from '@loomtiq/write';
import {
  RECEIPT_PRUNE_INTERVAL_MINUTES_DEFAULT,
  RECEIPT_PRUNE_MAX_PER_TENANT_DEFAULT,
  type AppEnv,
} from '../env';
import { ReceiptPruneWorker } from './receipt-prune-worker';
import { ReceiptPruner } from './receipt-pruner';

/** The tenant-context user of the receipt pruner. It writes no audit rows, but never reuse the id. */
const RECEIPT_PRUNER_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2106';

export const RECEIPT_PRUNE_WORKER = Symbol('RECEIPT_PRUNE_WORKER');

const MILLISECONDS_PER_MINUTE = 60_000;

/** One batch for one tenant, in that tenant's own transaction. Receipts of document commands stay. */
export function receiptBatchPruner(
  db: AppDatabase,
  retentionDays: number,
  now: () => Date = () => new Date(),
): (tenantId: string, limit: number) => Promise<number> {
  return (tenantId, limit) =>
    withTenantTransaction(
      db,
      { tenantId, userId: RECEIPT_PRUNER_ACTOR_ID, branchIds: [], companyIds: [] },
      (tx) =>
        pruneReceiptBatch(tx, now(), {
          retentionDays,
          batchSize: limit,
          keepCommandTypes: documentCommandTypes,
        }),
    );
}

/** The pruner has its own small pool, closed by its worker after the last pass. */
export function receiptPruneProviders(
  env: AppEnv,
  tenants: () => Promise<readonly string[]>,
  poolMax: number,
): Provider[] {
  const pool = createPool(env.DATABASE_URL, poolMax);
  const pruner = new ReceiptPruner({
    tenants,
    pruneBatch: receiptBatchPruner(
      createDatabase(pool),
      env.RECEIPT_RETENTION_DAYS ?? COMMAND_RECEIPT_RETENTION_DAYS,
    ),
    maxRowsPerTenant: env.RECEIPT_PRUNE_MAX_PER_TENANT ?? RECEIPT_PRUNE_MAX_PER_TENANT_DEFAULT,
  });
  const intervalMinutes =
    env.RECEIPT_PRUNE_INTERVAL_MINUTES ?? RECEIPT_PRUNE_INTERVAL_MINUTES_DEFAULT;
  const worker = new ReceiptPruneWorker(pruner, intervalMinutes * MILLISECONDS_PER_MINUTE, () =>
    pool.end(),
  );
  return [{ provide: RECEIPT_PRUNE_WORKER, useValue: worker }];
}
