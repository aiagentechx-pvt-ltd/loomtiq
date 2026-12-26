import { asc, eq, sum } from 'drizzle-orm';
import type { CloseRestDecision } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { expectedReceiptLineClosure } from './line-progress-schema';

interface ClosedLine {
  expectedReceiptLineId: string;
  quantityValue: string;
  unit: string;
  decision: CloseRestDecision;
  reasonCode: string;
  note: string | null;
}

export interface NewClosures {
  expectedReceipt: { id: string; branchId: string };
  lines: readonly ClosedLine[];
  /** True when the tolerance asked for a second person: that person is the one who closes. */
  neededApproval: boolean;
  /** The branch's business date. */
  closedOn: string;
  stamp: WriteStamp;
}

export type ClosureRecord = typeof expectedReceiptLineClosure.$inferSelect;

/** Adds the line closures of one command in one statement, and answers them as stored. */
export function insertClosures(tx: AppDatabase, closures: NewClosures): Promise<ClosureRecord[]> {
  const { expectedReceipt, lines, neededApproval, closedOn } = closures;
  const stamp = stampInsert({ ...closures.stamp, version: 1 });
  return tx
    .insert(expectedReceiptLineClosure)
    .values(
      lines.map((line) => ({
        ...stamp,
        ...line,
        id: uuidv7(),
        branchId: expectedReceipt.branchId,
        expectedReceiptId: expectedReceipt.id,
        neededApproval,
        closedOn,
      })),
    )
    .returning();
}

/** The line closures of an expected receipt, oldest first. */
export function findClosuresOf(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<ClosureRecord[]> {
  return tx
    .select()
    .from(expectedReceiptLineClosure)
    .where(eq(expectedReceiptLineClosure.expectedReceiptId, expectedReceiptId))
    .orderBy(asc(expectedReceiptLineClosure.createdAt), asc(expectedReceiptLineClosure.id));
}

/**
 * What the line closures closed on each line that has one. A shortage closed at confirm is not in it:
 * the closed quantity of the line's progress has both.
 */
export async function sumClosedByLine(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      lineId: expectedReceiptLineClosure.expectedReceiptLineId,
      closed: sum(expectedReceiptLineClosure.quantityValue),
    })
    .from(expectedReceiptLineClosure)
    .where(eq(expectedReceiptLineClosure.expectedReceiptId, expectedReceiptId))
    .groupBy(expectedReceiptLineClosure.expectedReceiptLineId);
  return new Map(rows.map((row) => [row.lineId, row.closed ?? '0']));
}
