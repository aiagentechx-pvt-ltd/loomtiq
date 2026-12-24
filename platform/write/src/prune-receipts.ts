import { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import { deleteExpiredReceipts } from '../infra/receipt-repository';

/** ADR-0008 section 4: a retry older than this is no longer a replay. */
export const COMMAND_RECEIPT_RETENTION_DAYS = 90;
export const RECEIPT_PRUNE_BATCH_SIZE = 1_000;

const MILLISECONDS_PER_DAY = 86_400_000;

const pruneOptionsSchema = z.object({
  retentionDays: z.int().positive().default(COMMAND_RECEIPT_RETENTION_DAYS),
  batchSize: z.int().positive().default(RECEIPT_PRUNE_BATCH_SIZE),
  /** Types (`module.name`) whose receipts never expire, because their id can arrive again at any time. */
  keepCommandTypes: z.array(z.string().min(1)).readonly().default([]),
});
export type PruneReceiptOptions = z.input<typeof pruneOptionsSchema>;

/** The instant before which a receipt has expired: `retentionDays` before `now`, in UTC. */
export function receiptCutoff(
  now: Date,
  retentionDays: number = COMMAND_RECEIPT_RETENTION_DAYS,
): Date {
  return new Date(now.getTime() - retentionDays * MILLISECONDS_PER_DAY);
}

/**
 * Deletes one batch of the session tenant's expired receipts and returns how many went.
 * The caller opens the tenant transaction, loops until it returns less than the batch size,
 * and logs the count. Pruning writes no audit rows (ADR-0008).
 */
export async function pruneReceiptBatch(
  tx: AppDatabase,
  now: Date,
  options: PruneReceiptOptions = {},
): Promise<number> {
  const { retentionDays, batchSize, keepCommandTypes } = pruneOptionsSchema.parse(options);
  return deleteExpiredReceipts(tx, {
    cutoff: receiptCutoff(now, retentionDays),
    limit: batchSize,
    keepCommandTypes,
  });
}
