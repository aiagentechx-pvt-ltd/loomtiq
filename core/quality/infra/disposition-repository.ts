import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { inspectionRequestStates } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  findStockKeysOfRequest,
  findStockKeysOfRequests,
  type RequestStockKey,
} from './request-stock-key-repository';
import { dispositionLine } from './result-schema';
import { disposition, inspectionRequest, inspectionRequestStockKey } from './schema';

const RELEASE_ACTION = 'release';
const PARTIAL_RELEASE_ACTION = 'partial_release';
/** Until it is decided or cancelled, a request waits for its stock. */
const WAITING_STATES: readonly (typeof inspectionRequestStates)[number][] = [
  'needs_standard',
  'requested',
  'ready',
  'in_progress',
  'awaiting_decision',
];

export interface RequestToDecide {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly stockKeyId: string | null;
  readonly lotCode: string;
  readonly lotValue: string;
  readonly lotUnit: string;
  readonly sourceModule: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  /** The request's stock key rows, empty when it is not made of handling units. */
  readonly stockKeys: readonly RequestStockKey[];
}

export type NewDisposition = Omit<
  typeof disposition.$inferInsert,
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id'
> & { id: string };

/** The request must belong to the branch deciding it; the scope alone lets a user see several. */
export async function findRequestToDecide(
  tx: AppDatabase,
  request: { requestId: string; branchId: string },
): Promise<RequestToDecide | null> {
  const rows = await tx
    .select({
      id: inspectionRequest.id,
      branchId: inspectionRequest.branchId,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      stockKeyId: inspectionRequest.stockKeyId,
      lotCode: inspectionRequest.lotCode,
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
      sourceModule: inspectionRequest.sourceModule,
      sourceType: inspectionRequest.sourceType,
      sourceId: inspectionRequest.sourceId,
    })
    .from(inspectionRequest)
    .where(
      and(
        eq(inspectionRequest.id, request.requestId),
        eq(inspectionRequest.branchId, request.branchId),
      ),
    )
    .limit(1)
    .for('update');
  const found = rows[0];
  if (!found) {
    return null;
  }
  return { ...found, stockKeys: await findStockKeysOfRequest(tx, found.id) };
}

const REQUEST_TO_DECIDE_COLUMNS = {
  id: inspectionRequest.id,
  branchId: inspectionRequest.branchId,
  version: inspectionRequest.version,
  state: inspectionRequest.state,
  stockKeyId: inspectionRequest.stockKeyId,
  lotCode: inspectionRequest.lotCode,
  lotValue: inspectionRequest.lotValue,
  lotUnit: inspectionRequest.lotUnit,
  sourceModule: inspectionRequest.sourceModule,
  sourceType: inspectionRequest.sourceType,
  sourceId: inspectionRequest.sourceId,
};

/** The requests (the caller holds their locks) of a receipt, with their stock keys, in one pair of statements. */
export async function findRequestsToDecide(
  tx: AppDatabase,
  request: { requestIds: readonly string[]; branchId: string },
): Promise<readonly RequestToDecide[]> {
  if (request.requestIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select(REQUEST_TO_DECIDE_COLUMNS)
    .from(inspectionRequest)
    .where(
      and(
        inArray(inspectionRequest.id, [...request.requestIds]),
        eq(inspectionRequest.branchId, request.branchId),
      ),
    );
  const keysByRequest = await findStockKeysOfRequests(
    tx,
    rows.map((row) => row.id),
  );
  const byId = new Map(
    rows.map((row) => [row.id, { ...row, stockKeys: keysByRequest.get(row.id) ?? [] }]),
  );
  return request.requestIds.flatMap((requestId) => {
    const found = byId.get(requestId);
    return found ? [found] : [];
  });
}

/** What one open request waits for on a stock key. */
export interface WaitingQuantity {
  readonly stockKeyId: string;
  readonly value: string;
  readonly unit: string;
}

/**
 * What the open requests of the branch wait for on these stock keys. Receipts of the same item
 * into the same place share a stock key, each with its own request. A handling unit's key belongs
 * to one request only, so requests made of units are not read.
 */
export async function findWaitingQuantities(
  tx: AppDatabase,
  wanted: { branchId: string; stockKeyIds: readonly string[] },
): Promise<readonly WaitingQuantity[]> {
  const rows = await tx
    .select({
      stockKeyId: inspectionRequest.stockKeyId,
      value: inspectionRequest.lotValue,
      unit: inspectionRequest.lotUnit,
    })
    .from(inspectionRequest)
    .where(
      and(
        eq(inspectionRequest.branchId, wanted.branchId),
        inArray(inspectionRequest.stockKeyId, [...wanted.stockKeyIds]),
        inArray(inspectionRequest.state, [...WAITING_STATES]),
      ),
    );
  return rows.flatMap(({ stockKeyId, ...quantity }) =>
    stockKeyId === null ? [] : [{ stockKeyId, ...quantity }],
  );
}

/**
 * The number of the first open request of the branch that names one of these stock keys, as its own
 * key or as the key of one of its handling units; null when none does. Letter case is ignored:
 * inventory takes the same id in capitals, so an exact match could be got round.
 */
export async function findOpenRequestNumberOnKeys(
  tx: AppDatabase,
  wanted: { branchId: string; stockKeyIds: readonly string[] },
): Promise<string | null> {
  if (wanted.stockKeyIds.length === 0) {
    return null;
  }
  const stockKeyIds = wanted.stockKeyIds.map((stockKeyId) => stockKeyId.toLowerCase());
  const [found] = await tx
    .select({ number: inspectionRequest.number })
    .from(inspectionRequest)
    .leftJoin(
      inspectionRequestStockKey,
      and(
        eq(inspectionRequestStockKey.tenantId, inspectionRequest.tenantId),
        eq(inspectionRequestStockKey.requestId, inspectionRequest.id),
      ),
    )
    .where(
      and(
        eq(inspectionRequest.branchId, wanted.branchId),
        inArray(inspectionRequest.state, [...WAITING_STATES]),
        or(
          inArray(sql`lower(${inspectionRequest.stockKeyId})`, stockKeyIds),
          inArray(sql`lower(${inspectionRequestStockKey.stockKeyId})`, stockKeyIds),
        ),
      ),
    )
    .orderBy(asc(inspectionRequest.number))
    .limit(1);
  return found?.number ?? null;
}

export interface StoredDispositionOfRequest {
  readonly requestId: string;
  readonly action: string;
  readonly state: string;
}

/** One statement for the dispositions already stored on these requests. */
export async function findDispositionsOfRequests(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, StoredDispositionOfRequest>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      requestId: disposition.requestId,
      action: disposition.action,
      state: disposition.state,
    })
    .from(disposition)
    .where(inArray(disposition.requestId, [...requestIds]));
  return new Map(rows.map((row) => [row.requestId, row]));
}

export async function insertDisposition(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewDisposition,
): Promise<void> {
  await tx.insert(disposition).values({ ...input, ...stampInsert(stamp) });
}

/** What a decision does with one stock key, with the key's own stored quantity. */
export interface NewDispositionLine {
  readonly stockKeyId: string;
  readonly handlingUnitCode: string;
  readonly action: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

/** One multi-row insert for every stock key of the decision, however many there are. */
export async function insertDispositionLines(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: { dispositionId: string; branchId: string; lines: readonly NewDispositionLine[] },
): Promise<void> {
  if (input.lines.length === 0) {
    return;
  }
  const { dispositionId, branchId } = input;
  await tx
    .insert(dispositionLine)
    .values(
      input.lines.map((line) => ({ ...line, dispositionId, branchId, ...stampInsert(stamp) })),
    );
}

/**
 * The stock keys, of those asked, that a release or partial release of this disposition releases:
 * one statement for the disposition's release lines, matched to the keys asked here without regard
 * to letter case, because a stored id may be in either case. The keys come back as asked. A missing
 * disposition, a reject or a key on a line that is not released gives none.
 */
export async function findReleasedStockKeyIds(
  tx: AppDatabase,
  wanted: { dispositionId: string; branchId: string; stockKeyIds: readonly string[] },
): Promise<string[]> {
  if (wanted.stockKeyIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ stockKeyId: dispositionLine.stockKeyId })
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
        eq(disposition.id, wanted.dispositionId),
        eq(disposition.branchId, wanted.branchId),
        inArray(disposition.action, [RELEASE_ACTION, PARTIAL_RELEASE_ACTION]),
        eq(dispositionLine.action, RELEASE_ACTION),
      ),
    );
  const released = new Set(rows.map((row) => row.stockKeyId.toLowerCase()));
  return wanted.stockKeyIds.filter((stockKeyId) => released.has(stockKeyId.toLowerCase()));
}

/** The stamp carries the new version. False when the stored version moved on. */
export async function markRequestDecided(
  tx: AppDatabase,
  request: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ state: 'decided', ...stampUpdate(stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}
