import { and, asc, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { receiptResult } from './result-schema';
import { disposition, inspectionRequest } from './schema';

const RELEASE_ACTIONS = ['release', 'partial_release'] as const;
const POSTED_STATE = 'posted';

export interface ReceiptRef {
  readonly module: string;
  readonly type: string;
  readonly id: string;
}

export interface RequestOfReceipt {
  readonly id: string;
  readonly number: string;
  readonly state: string;
}

export interface StoredReceiptResult {
  readonly id: string;
  readonly verdict: string;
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
  readonly verdict: string;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly recordedByName: string;
}

function receiptMatch(branchId: string, receipt: ReceiptRef) {
  return and(
    eq(inspectionRequest.branchId, branchId),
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
      id: receiptResult.id,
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
  if (requestIds.length === 0) {
    return null;
  }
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

function sourceKey(module: string, type: string, id: string): string {
  return `${module}\0${type}\0${id}`;
}

/** One statement for every receipt named by the requests, keyed by source module, type and id. */
export async function findReceiptResultsOfSources(
  tx: AppDatabase,
  branchId: string,
  sources: readonly ReceiptRef[],
): Promise<ReadonlyMap<string, StoredReceiptResult>> {
  if (sources.length === 0) {
    return new Map();
  }
  // Every line of one receipt names the same source: match each receipt once.
  const receipts = new Map(sources.map((source) => [receiptResultKey(source), source]));
  const matches = [...receipts.values()].map((source) =>
    and(
      eq(receiptResult.sourceModule, source.module),
      eq(receiptResult.sourceType, source.type),
      eq(receiptResult.sourceId, source.id),
    ),
  );
  const sourceMatch = or(...matches);
  if (!sourceMatch) {
    return new Map();
  }
  const rows = await tx
    .select({
      sourceModule: receiptResult.sourceModule,
      sourceType: receiptResult.sourceType,
      sourceId: receiptResult.sourceId,
      id: receiptResult.id,
      verdict: receiptResult.verdict,
      reasonCode: receiptResult.reasonCode,
      recordedAt: receiptResult.createdAt,
      recordedBy: receiptResult.recordedByName,
    })
    .from(receiptResult)
    .where(and(eq(receiptResult.branchId, branchId), sourceMatch));
  return new Map(
    rows.map((row) => [
      sourceKey(row.sourceModule, row.sourceType, row.sourceId),
      {
        id: row.id,
        verdict: row.verdict,
        reasonCode: row.reasonCode,
        recordedAt: row.recordedAt,
        recordedBy: row.recordedBy,
      },
    ]),
  );
}

export function receiptResultKey(receipt: ReceiptRef): string {
  return sourceKey(receipt.module, receipt.type, receipt.id);
}
