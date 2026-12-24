import { count, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { deliveryAttempt } from './delivery-schema';

type AttemptRow = typeof deliveryAttempt.$inferSelect;

/** One try of a delivery, whether or not it reached the adapter. */
export type NewAttempt = Pick<
  AttemptRow,
  | 'deliveryId'
  | 'attemptNumber'
  | 'trigger'
  | 'startedAt'
  | 'finishedAt'
  | 'outcome'
  | 'errorClass'
  | 'message'
  | 'sandbox'
  | 'payload'
>;

export async function insertAttempts(
  tx: AppDatabase,
  created: {
    readonly run: { readonly id: string; readonly branchId: string };
    readonly attempts: readonly NewAttempt[];
    readonly stamp: WriteStamp;
  },
): Promise<void> {
  if (created.attempts.length === 0) {
    return;
  }
  await tx.insert(deliveryAttempt).values(
    created.attempts.map((attempt) => ({
      ...stampInsert(created.stamp),
      ...attempt,
      id: uuidv7(),
      branchId: created.run.branchId,
      runId: created.run.id,
    })),
  );
}

/** How many documents a run sent, and how many of its tries failed. */
export async function countAttempts(
  tx: AppDatabase,
  runId: string,
): Promise<{ sent: number; failed: number }> {
  const outcomes = await tx
    .select({ outcome: deliveryAttempt.outcome, attempts: count() })
    .from(deliveryAttempt)
    .where(eq(deliveryAttempt.runId, runId))
    .groupBy(deliveryAttempt.outcome);
  const counts = { sent: 0, failed: 0 };
  for (const { outcome, attempts } of outcomes) {
    const arrived = outcome === 'delivered' || outcome === 'found_by_reference';
    counts[arrived ? 'sent' : 'failed'] += attempts;
  }
  return counts;
}
