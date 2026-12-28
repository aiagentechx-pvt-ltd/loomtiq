import { and, count, eq, exists, gt, inArray, min, ne, not, notExists, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceiptLineProgress } from './line-progress-schema';
import { expectedReceipt, goodsReceipt, goodsReceiptDiscrepancy, goodsReceiptLine } from './schema';
import { goodsReceiptUnloadingEvent } from './unloading-schema';

/** The expected receipt's goods receipts with one of these statuses (inside a subquery). */
function receiptsOf(tx: AppDatabase, condition: SQL | undefined) {
  return tx
    .select({ id: goodsReceipt.id })
    .from(goodsReceipt)
    .where(and(eq(goodsReceipt.expectedReceiptId, expectedReceipt.id), condition));
}

/**
 * A goods receipt with a `complete` unloading event. Complete is the last move of the timer,
 * so the latest event is `complete` exactly when a `complete` event exists.
 */
function unloadingCompleted(tx: AppDatabase): SQL {
  return exists(
    tx
      .select({ id: goodsReceiptUnloadingEvent.id })
      .from(goodsReceiptUnloadingEvent)
      .where(
        and(
          eq(goodsReceiptUnloadingEvent.goodsReceiptId, goodsReceipt.id),
          eq(goodsReceiptUnloadingEvent.action, 'complete'),
        ),
      ),
  );
}

/** A draft with no newer draft on the same expected receipt: the one the board shows (inside a subquery). */
function newestDraftOf(tx: AppDatabase): SQL | undefined {
  const newer = alias(goodsReceipt, 'newer_draft');
  return and(
    eq(goodsReceipt.status, 'draft'),
    notExists(
      tx
        .select({ id: newer.id })
        .from(newer)
        .where(
          and(
            eq(newer.expectedReceiptId, goodsReceipt.expectedReceiptId),
            eq(newer.status, 'draft'),
            gt(newer.id, goodsReceipt.id),
          ),
        ),
    ),
  );
}

/** For a query on `expected_receipt_line_progress`. */
export const LINE_STILL_EXPECTED = gt(expectedReceiptLineProgress.stillExpectedValue, '0');

/**
 * The expected receipt has a confirmed goods receipt and nothing is still expected on it. A delivery
 * confirmed before progress was kept has no rows, so nothing of it is still expected. For the `where`
 * of a query on `expected_receipt`: it refers to that query's row.
 */
export function isFinished(tx: AppDatabase): SQL {
  const rest = tx
    .select({ id: expectedReceiptLineProgress.id })
    .from(expectedReceiptLineProgress)
    .where(
      and(
        eq(expectedReceiptLineProgress.expectedReceiptId, expectedReceipt.id),
        LINE_STILL_EXPECTED,
      ),
    );
  return exists(receiptsOf(tx, and(eq(goodsReceipt.status, 'confirmed'), notExists(rest))));
}

/** What is still expected on an expected receipt after a confirmed part. */
export interface RestOfReceipt {
  lineCount: number;
  /** The branch's business date of the first part that left something open, or null when it was confirmed before that date was kept. */
  since: string | null;
}

/** The rest of each of these expected receipts, in one query. One with nothing still expected is left out. */
export async function findRestsOf(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, RestOfReceipt>> {
  const rows = await tx
    .select({
      id: expectedReceiptLineProgress.expectedReceiptId,
      lineCount: count(),
      since: min(expectedReceiptLineProgress.keptOpenSince),
    })
    .from(expectedReceiptLineProgress)
    .where(
      and(
        inArray(expectedReceiptLineProgress.expectedReceiptId, [...expectedReceiptIds]),
        LINE_STILL_EXPECTED,
      ),
    )
    .groupBy(expectedReceiptLineProgress.expectedReceiptId);
  return new Map(rows.map(({ id, ...rest }) => [id, rest]));
}

/** The joined goods receipt is the newest draft, not yet unloaded, of a delivery that is not finished: the unloading stage. */
export function stillUnloading(tx: AppDatabase): SQL | undefined {
  return and(newestDraftOf(tx), not(unloadingCompleted(tx)), not(isFinished(tx)));
}

/** The expected receipt's newest draft has at least one discrepancy on one of its lines (inside a subquery). */
export function newestDraftHasDiscrepancy(tx: AppDatabase): SQL {
  const discrepancyOnLine = tx
    .select({ id: goodsReceiptDiscrepancy.id })
    .from(goodsReceiptDiscrepancy)
    .innerJoin(
      goodsReceiptLine,
      eq(goodsReceiptLine.id, goodsReceiptDiscrepancy.goodsReceiptLineId),
    )
    .where(eq(goodsReceiptLine.goodsReceiptId, goodsReceipt.id));
  return exists(receiptsOf(tx, and(newestDraftOf(tx), exists(discrepancyOnLine))));
}

/**
 * A confirmed goods receipt with nothing still expected wins over a draft. Otherwise the newest draft
 * decides: with a completed unloading it is in review, or else unloading. Without a draft, a confirmed
 * one is part received, and a receipt with only discarded goods receipts is still expected. The
 * conditions say the same as `domain/inbound-stage.ts`. The stage is a string, because the contract
 * may list one before this module handles it. Such a stage matches nothing: an undefined condition
 * would be dropped and match every row.
 */
export function stageCondition(tx: AppDatabase, stage: string): SQL | undefined {
  const finished = isFinished(tx);
  const newestDraft = newestDraftOf(tx);
  switch (stage) {
    case 'expected':
      return notExists(receiptsOf(tx, ne(goodsReceipt.status, 'discarded')));
    case 'unloading':
      return and(
        exists(receiptsOf(tx, and(newestDraft, not(unloadingCompleted(tx))))),
        not(finished),
      );
    case 'in_review':
      return and(exists(receiptsOf(tx, and(newestDraft, unloadingCompleted(tx)))), not(finished));
    case 'part_received':
      return and(
        exists(receiptsOf(tx, eq(goodsReceipt.status, 'confirmed'))),
        notExists(receiptsOf(tx, eq(goodsReceipt.status, 'draft'))),
        not(finished),
      );
    case 'confirmed':
      return finished;
    default:
      return sql`false`;
  }
}
