import { and, eq, exists, gt, ne, not, notExists, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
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

/** The joined goods receipt is the newest draft, not yet unloaded, of a receipt that is not confirmed: the unloading stage. */
export function stillUnloading(tx: AppDatabase): SQL | undefined {
  return and(
    newestDraftOf(tx),
    not(unloadingCompleted(tx)),
    notExists(receiptsOf(tx, eq(goodsReceipt.status, 'confirmed'))),
  );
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
 * Confirmed wins over draft; the newest draft decides: with a completed unloading it is in review,
 * otherwise unloading. A receipt with only discarded goods receipts is still expected. The
 * stage is a string, because the contract may list one before this module handles it. Such a stage
 * matches nothing: an undefined condition would be dropped and match every row.
 */
export function stageCondition(tx: AppDatabase, stage: string): SQL | undefined {
  const confirmed = receiptsOf(tx, eq(goodsReceipt.status, 'confirmed'));
  const newestDraft = newestDraftOf(tx);
  switch (stage) {
    case 'expected':
      return notExists(receiptsOf(tx, ne(goodsReceipt.status, 'discarded')));
    case 'unloading':
      return and(
        exists(receiptsOf(tx, and(newestDraft, not(unloadingCompleted(tx))))),
        notExists(confirmed),
      );
    case 'in_review':
      return and(
        exists(receiptsOf(tx, and(newestDraft, unloadingCompleted(tx)))),
        notExists(confirmed),
      );
    case 'confirmed':
      return exists(confirmed);
    default:
      return sql`false`;
  }
}
