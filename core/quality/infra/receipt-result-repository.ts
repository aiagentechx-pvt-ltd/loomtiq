import { and, asc, eq, inArray, ne, or } from 'drizzle-orm';
import type { receiptResultVerdicts } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { RELEASE_ACTIONS } from './disposition-repository';
import { receiptResult } from './result-schema';
import { disposition, inspectionRequest, PRODUCTION_OUTPUT_SOURCE } from './schema';

const POSTED_STATE = 'posted';

export interface ReceiptRef {
  readonly module: string;
  readonly type: string;
  readonly id: string;
}

type ReceiptResultVerdict = (typeof receiptResultVerdicts)[number];

/** The receipt a request came from, or null for a manual, import or production output request. */
export function receiptOf(request: {
  source: string;
  sourceModule: string | null;
  sourceType: string | null;
  sourceId: string | null;
}): ReceiptRef | null {
  if (request.source === PRODUCTION_OUTPUT_SOURCE) {
    return null;
  }
  if (request.sourceModule === null || request.sourceType === null || request.sourceId === null) {
    return null;
  }
  return { module: request.sourceModule, type: request.sourceType, id: request.sourceId };
}

export interface RequestOfReceipt {
  readonly id: string;
  readonly number: string;
  readonly state: string;
}

export interface StoredReceiptResult {
  readonly verdict: ReceiptResultVerdict;
  readonly reasonCode: string | null;
  readonly recordedAt: Date;
  readonly recordedBy: string;
}

export interface NewReceiptResult {
  readonly id: string;
  readonly branchId: string;
  readonly sourceModule: string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly verdict: ReceiptResultVerdict;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly recordedByName: string;
}

function receiptMatch(branchId: string, receipt: ReceiptRef) {
  return and(
    eq(inspectionRequest.branchId, branchId),
    ne(inspectionRequest.source, PRODUCTION_OUTPUT_SOURCE),
    eq(inspectionRequest.sourceModule, receipt.module),
    eq(inspectionRequest.sourceType, receipt.type),
    eq(inspectionRequest.sourceId, receipt.id),
  );
}

/** Locks every request of the receipt on this branch, in id order, so a release cannot race the record. */
export async function lockRequestsOfReceipt(
  tx: AppDatabase,
  branchId: string,
  receipt: ReceiptRef,
): Promise<readonly RequestOfReceipt[]> {
  return tx
    .select({
      id: inspectionRequest.id,
      number: inspectionRequest.number,
      state: inspectionRequest.state,
    })
    .from(inspectionRequest)
    .where(receiptMatch(branchId, receipt))
    .orderBy(asc(inspectionRequest.id))
    .for('update');
}

export async function findReceiptResult(
  tx: AppDatabase,
  branchId: string,
  receipt: ReceiptRef,
): Promise<StoredReceiptResult | null> {
  const [found] = await tx
    .select({
      verdict: receiptResult.verdict,
      reasonCode: receiptResult.reasonCode,
      recordedAt: receiptResult.createdAt,
      recordedBy: receiptResult.recordedByName,
    })
    .from(receiptResult)
    .where(
      and(
        eq(receiptResult.branchId, branchId),
        eq(receiptResult.sourceModule, receipt.module),
        eq(receiptResult.sourceType, receipt.type),
        eq(receiptResult.sourceId, receipt.id),
      ),
    )
    .limit(1);
  return found ?? null;
}

/** The number of a request of this receipt that already has a posted release or partial release. */
export async function findReleasedRequestNumber(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<string | null> {
  const [found] = await tx
    .select({ number: inspectionRequest.number })
    .from(disposition)
    .innerJoin(inspectionRequest, eq(inspectionRequest.id, disposition.requestId))
    .where(
      and(
        inArray(disposition.requestId, [...requestIds]),
        inArray(disposition.action, [...RELEASE_ACTIONS]),
        eq(disposition.state, POSTED_STATE),
      ),
    )
    .limit(1);
  return found?.number ?? null;
}

export async function insertReceiptResult(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewReceiptResult,
): Promise<void> {
  await tx.insert(receiptResult).values({ ...input, ...stampInsert(stamp) });
}

export function receiptResultKey(receipt: ReceiptRef): string {
  return `${receipt.module}\0${receipt.type}\0${receipt.id}`;
}

/** One statement for every receipt listed, keyed by `receiptResultKey`. */
export async function findReceiptResults(
  tx: AppDatabase,
  branchId: string,
  receipts: readonly ReceiptRef[],
): Promise<ReadonlyMap<string, StoredReceiptResult>> {
  if (receipts.length === 0) {
    return new Map();
  }
  // Every line of one receipt names the same receipt: match each receipt once.
  const distinctReceipts = new Map(receipts.map((receipt) => [receiptResultKey(receipt), receipt]));
  const matches = [...distinctReceipts.values()].map((receipt) =>
    and(
      eq(receiptResult.sourceModule, receipt.module),
      eq(receiptResult.sourceType, receipt.type),
      eq(receiptResult.sourceId, receipt.id),
    ),
  );
  const receiptMatches = or(...matches);
  if (!receiptMatches) {
    return new Map();
  }
  const rows = await tx
    .select({
      sourceModule: receiptResult.sourceModule,
      sourceType: receiptResult.sourceType,
      sourceId: receiptResult.sourceId,
      verdict: receiptResult.verdict,
      reasonCode: receiptResult.reasonCode,
      recordedAt: receiptResult.createdAt,
      recordedBy: receiptResult.recordedByName,
    })
    .from(receiptResult)
    .where(and(eq(receiptResult.branchId, branchId), receiptMatches));
  return new Map(
    rows.map((row) => [
      receiptResultKey({ module: row.sourceModule, type: row.sourceType, id: row.sourceId }),
      {
        verdict: row.verdict,
        reasonCode: row.reasonCode,
        recordedAt: row.recordedAt,
        recordedBy: row.recordedBy,
      },
    ]),
  );
}
