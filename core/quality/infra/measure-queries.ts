import { and, between, eq, inArray, isNotNull, isNull, max, ne, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { DateWindow, ReportWindows } from '@loomtiq/periods';
import { RELEASE_ACTION, RELEASE_ACTIONS, WAITING_STATES } from './disposition-repository';
import { disposition, inspectionRequest, PRODUCTION_OUTPUT_SOURCE } from './schema';

const countWhere = (condition: SQL | undefined) =>
  sql<number>`(count(*) filter (where ${condition}))::int`.mapWith(Number);

const decidedIn = ({ from, to }: DateWindow) => between(disposition.decidedOn, from, to);

const passedIn = (window: DateWindow) =>
  and(decidedIn(window), eq(disposition.action, RELEASE_ACTION));

/**
 * The first decisions of the branch on lots that suppliers sent, in both windows, and how many
 * released the whole lot. What production made is not incoming, whatever kind its request has. A decision without a stored date falls in no window.
 */
export async function countFirstPass(
  tx: AppDatabase,
  branchId: string,
  { current, previous }: ReportWindows,
) {
  const [counts] = await tx
    .select({
      currentPassed: countWhere(passedIn(current)),
      currentDecided: countWhere(decidedIn(current)),
      previousPassed: countWhere(passedIn(previous)),
      previousDecided: countWhere(decidedIn(previous)),
    })
    .from(disposition)
    .innerJoin(inspectionRequest, eq(inspectionRequest.id, disposition.requestId))
    .where(
      and(
        eq(disposition.branchId, branchId),
        between(disposition.decidedOn, previous.from, current.to),
        eq(inspectionRequest.kind, 'incoming'),
        ne(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE),
        isNull(inspectionRequest.previousRequestId),
      ),
    );
  if (counts === undefined) {
    throw new Error(`The first-pass count of branch ${branchId} returned no row.`);
  }
  return {
    current: { passed: counts.currentPassed, decided: counts.currentDecided },
    previous: { passed: counts.previousPassed, decided: counts.previousDecided },
  };
}

export interface ReceiptRelease {
  /** Requests of the receipt that are neither decided nor cancelled. */
  readonly openRequests: number;
  /** The newest release or partial release; null when nothing was released. */
  readonly lastReleasedAt: Date | null;
}

/**
 * One statement for every receipt listed, keyed by receipt id; a receipt with no request has no
 * entry. Reads only requests that name a receipt line, as a goods receipt always does, so that the
 * unique index on the source line serves it.
 */
export async function findReceiptReleases(
  tx: AppDatabase,
  receipts: { branchId: string; module: string; type: string; ids: readonly string[] },
): Promise<ReadonlyMap<string, ReceiptRelease>> {
  if (receipts.ids.length === 0) {
    return new Map();
  }
  // A request has at most one disposition, so the join repeats no request. The disposition's state
  // is not filtered: a lot with no stock key to move is released too, as `recorded`, not `posted`.
  const rows = await tx
    .select({
      // Never null here: the filter matches it to the ids asked.
      receiptId: sql<string>`${inspectionRequest.sourceId}`,
      openRequests: countWhere(inArray(inspectionRequest.state, [...WAITING_STATES])),
      lastReleasedAt: max(disposition.createdAt),
    })
    .from(inspectionRequest)
    .leftJoin(
      disposition,
      and(
        eq(disposition.requestId, inspectionRequest.id),
        inArray(disposition.action, [...RELEASE_ACTIONS]),
      ),
    )
    .where(
      and(
        eq(inspectionRequest.branchId, receipts.branchId),
        eq(inspectionRequest.sourceModule, receipts.module),
        eq(inspectionRequest.sourceType, receipts.type),
        inArray(inspectionRequest.sourceId, [...receipts.ids]),
        isNotNull(inspectionRequest.sourceLineId),
      ),
    )
    .groupBy(inspectionRequest.sourceId);
  return new Map(rows.map(({ receiptId, ...release }) => [receiptId, release]));
}
