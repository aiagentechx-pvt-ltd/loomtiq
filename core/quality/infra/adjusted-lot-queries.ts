import { and, asc, desc, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  ADJUST_ACTION,
  isOneOfKeys,
  RELEASE_ACTION,
  RELEASE_ACTIONS,
  type RequestToDecide,
  WAITING_STATES,
} from './disposition-repository';
import { dispositionLine } from './result-schema';
import {
  disposition,
  GOODS_RECEIPT_SOURCE,
  inspectionRequest,
  inspectionRequestStockKey,
  PRODUCTION_OUTPUT_SOURCE,
} from './schema';

/**
 * The requests of the branch for the same lot: the same item, variant and lot code. A request may
 * leave the variant out, so one without a variant may be for any of them.
 */
function isSameLot({ branchId, itemId, variantId, lotCode }: RequestToDecide) {
  return and(
    eq(inspectionRequest.branchId, branchId),
    eq(inspectionRequest.itemId, itemId),
    variantId === null
      ? undefined
      : or(isNull(inspectionRequest.variantId), eq(inspectionRequest.variantId, variantId)),
    eq(inspectionRequest.lotCode, lotCode),
  );
}

/**
 * Locks every open request, this one included, on the same lot or on one of its stock keys, in id
 * order. Two decisions on one lot then run one after the other, and the second sees the first.
 */
export async function lockOpenRequestsOfStock(
  tx: AppDatabase,
  request: RequestToDecide,
): Promise<void> {
  const stockKeyIds = request.stockKeys.map((key) => key.stockKeyId);
  if (request.stockKeyId !== null) {
    stockKeyIds.push(request.stockKeyId);
  }
  // Not the left join of `openRequestOnKeys`: `for update` cannot lock the optional side of a join.
  const unitOnKeys = tx
    .select({ id: inspectionRequestStockKey.id })
    .from(inspectionRequestStockKey)
    .where(
      and(
        eq(inspectionRequestStockKey.tenantId, inspectionRequest.tenantId),
        eq(inspectionRequestStockKey.requestId, inspectionRequest.id),
        isOneOfKeys(inspectionRequestStockKey.stockKeyId, stockKeyIds),
      ),
    );
  await tx
    .select({ id: inspectionRequest.id })
    .from(inspectionRequest)
    .where(
      and(
        eq(inspectionRequest.branchId, request.branchId),
        inArray(inspectionRequest.state, [...WAITING_STATES]),
        or(
          isSameLot(request),
          isOneOfKeys(inspectionRequest.stockKeyId, stockKeyIds),
          exists(unitOnKeys),
        ),
      ),
    )
    .orderBy(asc(inspectionRequest.id))
    .for('update');
}

/**
 * By id, which is made once the decision holds its locks. `created_at` is the instant the command
 * started, so it is out of order when a decision waited for another one.
 */
const NEWEST_DECISION_FIRST = desc(disposition.id);

function idsOfAdjustments(decisions: readonly { id: string; action: string }[]): string[] {
  return decisions.filter(({ action }) => action === ADJUST_ACTION).map(({ id }) => id);
}

/**
 * The adjustments the lot still waits for. By item, variant and lot code, because a lot that moved has
 * another stock key. Only lots of production output count: a received lot with the same code is
 * another lot. The newest decision is taken per variant: a request that names none may be for any, and
 * the release of one variant says nothing about another.
 */
async function findOpenAdjustmentsOfLot(
  tx: AppDatabase,
  request: RequestToDecide,
): Promise<string[]> {
  if (request.source === GOODS_RECEIPT_SOURCE) {
    return [];
  }
  const lastPerVariant = await tx
    .selectDistinctOn([inspectionRequest.variantId], {
      id: disposition.id,
      action: disposition.action,
    })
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
        isSameLot(request),
        eq(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE),
        inArray(disposition.action, [ADJUST_ACTION, ...RELEASE_ACTIONS]),
      ),
    )
    .orderBy(inspectionRequest.variantId, NEWEST_DECISION_FIRST);
  return idsOfAdjustments(lastPerVariant);
}

/** The adjustments these stock keys still wait for: a request may give the same stock another lot code. */
async function findOpenAdjustmentsOfKeys(
  tx: AppDatabase,
  branchId: string,
  stockKeyIds: readonly string[],
): Promise<string[]> {
  if (stockKeyIds.length === 0) {
    return [];
  }
  const stockKey = sql`lower(${dispositionLine.stockKeyId})`;
  const lastPerKey = await tx
    .selectDistinctOn([stockKey], { id: disposition.id, action: dispositionLine.action })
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
        eq(disposition.branchId, branchId),
        isOneOfKeys(dispositionLine.stockKeyId, stockKeyIds),
        inArray(dispositionLine.action, [ADJUST_ACTION, RELEASE_ACTION]),
      ),
    )
    .orderBy(stockKey, NEWEST_DECISION_FIRST);
  return idsOfAdjustments(lastPerKey);
}

/**
 * What a decision wants to release, and the lot result to compare with an adjustment. Over several
 * rounds it is the first one: a later result also rests on units judged before the adjustment.
 */
export interface ReleaseToCheck {
  readonly stockKeyIds: readonly string[];
  readonly firstLotResultId: string | null;
}

/**
 * True when the lot, or one of the released stock keys, was held for an adjustment, was not released
 * since, and the request has no lot result, or a first one from before it. Only a release ends the
 * wait for the other requests: a rejection may have covered another part of the lot, or another lot
 * on the same key.
 *
 * Ids are compared, not times: both a result and a decision get theirs while they hold the request.
 */
export async function awaitsRetest(
  tx: AppDatabase,
  request: RequestToDecide,
  release: ReleaseToCheck,
): Promise<boolean> {
  const { stockKeyIds, firstLotResultId } = release;
  const ofLot = await findOpenAdjustmentsOfLot(tx, request);
  const ofKeys = await findOpenAdjustmentsOfKeys(tx, request.branchId, stockKeyIds);
  return [...ofLot, ...ofKeys].some(
    (adjustmentId) => firstLotResultId === null || firstLotResultId < adjustmentId,
  );
}
