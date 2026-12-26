import { asc, eq, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { expectedReceiptLineProgress } from './line-progress-schema';

export interface LineProgressValues {
  expectedReceiptLineId: string;
  declaredValue: string;
  receivedValue: string;
  closedValue: string;
  stillExpectedValue: string;
  unit: string;
  /** The branch's business date since which a rest is kept open. Null when nothing is still expected. */
  keptOpenSince: string | null;
}

export type LineProgressRecord = typeof expectedReceiptLineProgress.$inferSelect;

/** The stored progress of an expected receipt, one row per line. Empty while no part is confirmed. */
export function findProgressOf(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<LineProgressRecord[]> {
  return tx
    .select()
    .from(expectedReceiptLineProgress)
    .where(eq(expectedReceiptLineProgress.expectedReceiptId, expectedReceiptId))
    .orderBy(asc(expectedReceiptLineProgress.expectedReceiptLineId));
}

/** Writes the progress of these lines in one statement: a line that has a row keeps it, with its version raised. */
export function replaceProgress(
  tx: AppDatabase,
  progress: {
    expectedReceipt: { id: string; branchId: string };
    lines: readonly LineProgressValues[];
    stamp: WriteStamp;
  },
): Promise<LineProgressRecord[]> {
  const { expectedReceipt, lines } = progress;
  const stamp = stampInsert({ ...progress.stamp, version: 1 });
  return tx
    .insert(expectedReceiptLineProgress)
    .values(
      lines.map((line) => ({
        ...stamp,
        ...line,
        id: uuidv7(),
        branchId: expectedReceipt.branchId,
        expectedReceiptId: expectedReceipt.id,
      })),
    )
    .onConflictDoUpdate({
      target: [
        expectedReceiptLineProgress.tenantId,
        expectedReceiptLineProgress.expectedReceiptLineId,
      ],
      set: {
        declaredValue: sql`excluded.declared_value`,
        receivedValue: sql`excluded.received_value`,
        closedValue: sql`excluded.closed_value`,
        stillExpectedValue: sql`excluded.still_expected_value`,
        unit: sql`excluded.unit`,
        keptOpenSince: sql`excluded.kept_open_since`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
        version: sql`${expectedReceiptLineProgress.version} + 1`,
      },
    })
    .returning();
}
