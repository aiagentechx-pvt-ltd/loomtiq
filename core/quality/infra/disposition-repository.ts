import { and, asc, eq, exists, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { receiptFailVerdict, type inspectionRequestStates } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  findStockKeysOfRequest,
  findStockKeysOfRequests,
  type RequestStockKey,
} from './request-stock-key-repository';
import { FAIL_VERDICT } from './inspection-queries';
import { dispositionLine, lotResult, receiptResult, unitResult } from './result-schema';
import {
  disposition,
  inspection,
  inspectionRequest,
  inspectionRequestStockKey,
  inspectionUnit,
  PRODUCTION_OUTPUT_SOURCE,
} from './schema';

export const RELEASE_ACTION = 'release';
/** Keeps a failed lot of production output held, to be corrected and tested again (ADR-0026, 25 Dec 2026). */
export const ADJUST_ACTION = 'adjust';
/** The actions that make stock of a lot available. */
export const RELEASE_ACTIONS = [RELEASE_ACTION, 'partial_release'] as const;
/** Its inspection is finished: the lot has a result, and so does each unit that was inspected. */
export const JUDGED_STATE = 'awaiting_decision';
/** Until it is decided or cancelled, a request waits for its stock. */
export const WAITING_STATES: readonly (typeof inspectionRequestStates)[number][] = [
  'needs_standard',
  'requested',
  'ready',
  'in_progress',
  JUDGED_STATE,
];

export interface RequestToDecide {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly kind: string;
  readonly supplierId: string | null;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly stockKeyId: string | null;
  readonly lotCode: string;
  readonly lotValue: string;
  readonly lotUnit: string;
  readonly source: string;
  readonly sourceModule: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly previousRequestId: string | null;
  /** The request's stock key rows, empty when it is not made of handling units. */
  readonly stockKeys: readonly RequestStockKey[];
}

/** `decidedOn` is required here, though the column is nullable, so no caller can forget the date. */
export type NewDisposition = Omit<
  typeof disposition.$inferInsert,
  | 'createdAt'
  | 'createdBy'
  | 'updatedAt'
  | 'updatedBy'
  | 'version'
  | 'tenantId'
  | 'id'
  | 'decidedOn'
> & { id: string; decidedOn: string | null };

const REQUEST_TO_DECIDE_COLUMNS = {
  id: inspectionRequest.id,
  branchId: inspectionRequest.branchId,
  version: inspectionRequest.version,
  state: inspectionRequest.state,
  kind: inspectionRequest.kind,
  supplierId: inspectionRequest.supplierId,
  itemId: inspectionRequest.itemId,
  variantId: inspectionRequest.variantId,
  stockKeyId: inspectionRequest.stockKeyId,
  lotCode: inspectionRequest.lotCode,
  lotValue: inspectionRequest.lotValue,
  lotUnit: inspectionRequest.lotUnit,
  source: inspectionRequest.source,
  sourceModule: inspectionRequest.sourceModule,
  sourceType: inspectionRequest.sourceType,
  sourceId: inspectionRequest.sourceId,
  previousRequestId: inspectionRequest.previousRequestId,
};

/** The request must belong to the branch deciding it; the scope alone lets a user see several. */
export async function findRequestToDecide(
  tx: AppDatabase,
  request: { requestId: string; branchId: string },
): Promise<RequestToDecide | null> {
  const rows = await tx
    .select(REQUEST_TO_DECIDE_COLUMNS)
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

/** These requests with their stock keys, in one pair of statements. It locks nothing. */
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
    // The same id in another letter case is the same request, and PostgreSQL answers in lower case.
    const found = byId.get(requestId.toLowerCase());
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

interface WantedStockKeys {
  readonly branchId: string;
  readonly stockKeyIds: readonly string[];
}

/** Letter case is ignored: inventory accepts the same id in capitals, so an exact match would miss it. */
export function isOneOfKeys(column: AnyPgColumn, stockKeyIds: readonly string[]) {
  const wantedKeys = stockKeyIds.map((stockKeyId) => stockKeyId.toLowerCase());
  return inArray(sql`lower(${column})`, wantedKeys);
}

/**
 * The open requests of the branch that name one of these stock keys, as their own key or as the
 * key of one of their handling units.
 */
function openRequestOnKeys({ branchId, stockKeyIds }: WantedStockKeys) {
  return and(
    eq(inspectionRequest.branchId, branchId),
    inArray(inspectionRequest.state, [...WAITING_STATES]),
    or(
      isOneOfKeys(inspectionRequest.stockKeyId, stockKeyIds),
      isOneOfKeys(inspectionRequestStockKey.stockKeyId, stockKeyIds),
    ),
  );
}

const STOCK_KEYS_OF_REQUEST = and(
  eq(inspectionRequestStockKey.tenantId, inspectionRequest.tenantId),
  eq(inspectionRequestStockKey.requestId, inspectionRequest.id),
);

/** The number of the first open request of the branch on one of these stock keys; null when none is. */
export async function findOpenRequestNumberOnKeys(
  tx: AppDatabase,
  wanted: WantedStockKeys,
): Promise<string | null> {
  if (wanted.stockKeyIds.length === 0) {
    return null;
  }
  const [found] = await tx
    .select({ number: inspectionRequest.number })
    .from(inspectionRequest)
    .leftJoin(inspectionRequestStockKey, STOCK_KEYS_OF_REQUEST)
    .where(openRequestOnKeys(wanted))
    .orderBy(asc(inspectionRequest.number))
    .limit(1);
  return found?.number ?? null;
}

/** Those of these stock keys that an open request of the branch names. The ids come back as asked. */
export async function findStockKeysInOpenRequests(
  tx: AppDatabase,
  wanted: WantedStockKeys,
): Promise<ReadonlySet<string>> {
  if (wanted.stockKeyIds.length === 0) {
    return new Set();
  }
  const rows = await tx
    .select({
      ownKeyId: inspectionRequest.stockKeyId,
      unitKeyId: inspectionRequestStockKey.stockKeyId,
    })
    .from(inspectionRequest)
    .leftJoin(inspectionRequestStockKey, STOCK_KEYS_OF_REQUEST)
    .where(openRequestOnKeys(wanted));
  const named = new Set(
    rows.flatMap(({ ownKeyId, unitKeyId }) => [ownKeyId?.toLowerCase(), unitKeyId?.toLowerCase()]),
  );
  return new Set(wanted.stockKeyIds.filter((stockKeyId) => named.has(stockKeyId.toLowerCase())));
}

/** The request's lot or receipt failed, or one of its units on these stock keys did. */
function failedOnKeys(tx: AppDatabase, stockKeyIds: readonly string[]) {
  const failedLot = tx
    .select({ id: lotResult.id })
    .from(inspection)
    .innerJoin(lotResult, eq(lotResult.inspectionId, inspection.id))
    .where(
      and(eq(inspection.requestId, inspectionRequest.id), eq(lotResult.verdict, FAIL_VERDICT)),
    );
  // Through the inspection, so both joins use an index: inspection_unit has none on request_id.
  const failedUnit = tx
    .select({ id: unitResult.id })
    .from(inspection)
    .innerJoin(inspectionUnit, eq(inspectionUnit.inspectionId, inspection.id))
    .innerJoin(unitResult, eq(unitResult.unitId, inspectionUnit.id))
    .where(
      and(
        eq(inspection.requestId, inspectionRequest.id),
        eq(unitResult.verdict, FAIL_VERDICT),
        isOneOfKeys(inspectionUnit.stockKeyId, stockKeyIds),
      ),
    );
  const failedReceipt = tx
    .select({ id: receiptResult.id })
    .from(receiptResult)
    .where(
      and(
        ne(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE),
        eq(receiptResult.branchId, inspectionRequest.branchId),
        eq(receiptResult.sourceModule, inspectionRequest.sourceModule),
        eq(receiptResult.sourceType, inspectionRequest.sourceType),
        eq(receiptResult.sourceId, inspectionRequest.sourceId),
        eq(receiptResult.verdict, receiptFailVerdict),
      ),
    );
  return or(exists(failedLot), exists(failedUnit), exists(failedReceipt));
}

/**
 * The same rule as `receiptOf` answering null, in SQL: change both together. The source id is enough,
 * because a request stores its whole source document or none of it.
 */
const HAS_NO_RECEIPT = or(
  isNull(inspectionRequest.sourceId),
  eq(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE),
);

/**
 * The number of the first open request on one of these stock keys that has not passed it: the
 * request still waits for its inspection, or its lot, receipt or unit on the key failed. Null when
 * there is none. `sources` says whether requests that came from a receipt count too.
 */
export async function findUnpassedRequestNumberOnKeys(
  tx: AppDatabase,
  wanted: WantedStockKeys & { sources: 'any' | 'without_receipt' },
): Promise<string | null> {
  if (wanted.stockKeyIds.length === 0) {
    return null;
  }
  const [found] = await tx
    .select({ number: inspectionRequest.number })
    .from(inspectionRequest)
    .leftJoin(inspectionRequestStockKey, STOCK_KEYS_OF_REQUEST)
    .where(
      and(
        openRequestOnKeys(wanted),
        wanted.sources === 'any' ? undefined : HAS_NO_RECEIPT,
        or(ne(inspectionRequest.state, JUDGED_STATE), failedOnKeys(tx, wanted.stockKeyIds)),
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
        inArray(disposition.action, [...RELEASE_ACTIONS]),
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
