import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  ADJUST_ACTION,
  isOneOfKeys,
  RELEASE_ACTION,
  RELEASE_ACTIONS,
  type RequestToDecide,
} from './disposition-repository';
import { dispositionLine } from './result-schema';
import { disposition, inspectionRequest } from './schema';

type RequestToRelease = Pick<RequestToDecide, 'branchId' | 'itemId' | 'lotCode'>;

/** Newest first. The id breaks a tie, and never `decided_on`, which is a business date. */
const NEWEST_DECISION_FIRST = [desc(disposition.createdAt), desc(disposition.id)];

/** By item and lot code, because a lot that moved has another stock key. */
async function isLotAwaitingRetest(tx: AppDatabase, request: RequestToRelease): Promise<boolean> {
  const [last] = await tx
    .select({ action: disposition.action })
    .from(disposition)
    .innerJoin(
      inspectionRequest,
      and(
        eq(inspectionRequest.tenantId, disposition.tenantId),
        eq(inspectionRequest.id, disposition.requestId),
      ),
    )
    .where(
      and(
        eq(inspectionRequest.branchId, request.branchId),
        eq(inspectionRequest.itemId, request.itemId),
        eq(inspectionRequest.lotCode, request.lotCode),
        inArray(disposition.action, [ADJUST_ACTION, ...RELEASE_ACTIONS]),
      ),
    )
    .orderBy(...NEWEST_DECISION_FIRST)
    .limit(1);
  return last?.action === ADJUST_ACTION;
}

/** By stock key, because a request may give the same stock another lot code. */
async function isAnyKeyAwaitingRetest(
  tx: AppDatabase,
  request: RequestToRelease,
  stockKeyIds: readonly string[],
): Promise<boolean> {
  if (stockKeyIds.length === 0) {
    return false;
  }
  const stockKey = sql`lower(${dispositionLine.stockKeyId})`;
  const lastPerKey = await tx
    .selectDistinctOn([stockKey], { action: dispositionLine.action })
    .from(dispositionLine)
    .innerJoin(
      disposition,
      and(
        eq(disposition.tenantId, dispositionLine.tenantId),
        eq(disposition.id, dispositionLine.dispositionId),
      ),
    )
    .where(
      and(
        eq(disposition.branchId, request.branchId),
        isOneOfKeys(dispositionLine.stockKeyId, stockKeyIds),
        inArray(dispositionLine.action, [ADJUST_ACTION, RELEASE_ACTION]),
      ),
    )
    .orderBy(stockKey, ...NEWEST_DECISION_FIRST);
  return lastPerKey.some((last) => last.action === ADJUST_ACTION);
}

/**
 * True when the lot, or one of these stock keys, was held for an adjustment and not released since.
 * Only a release ends the wait: it needed a new inspection, while a rejection may have covered
 * another part of the lot, or another lot on the same key.
 */
export async function awaitsRetest(
  tx: AppDatabase,
  request: RequestToRelease,
  stockKeyIds: readonly string[],
): Promise<boolean> {
  return (
    (await isLotAwaitingRetest(tx, request)) ||
    (await isAnyKeyAwaitingRetest(tx, request, stockKeyIds))
  );
}
