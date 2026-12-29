import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { foldLineProgress, type LineProgressEvent } from '../domain/line-progress';
import {
  changeExpectedReceiptRow,
  findExpectedReceiptForUpdate,
  type ExpectedReceiptRecord,
} from '../infra/expected-receipt-repository';
import { findClosuresOf, type ClosureRecord } from '../infra/line-closure-repository';
import {
  findConfirmedPartsOf,
  findDeclaredLinesOf,
  type ConfirmedPart,
} from '../infra/line-progress-facts';
import {
  findProgressOf,
  replaceProgress,
  type LineProgressRecord,
  type LineProgressValues,
} from '../infra/line-progress-repository';
import { invalid, notFound, versionConflict } from './errors';

const PROGRESS_ENTITY = 'expected_receipt_line_progress';
const RECEIPT_ENTITY = 'expected_receipt';
const SUBMITTED = 'submitted';
const RECEIVED = 'received';

export interface StillExpectedLine {
  readonly expectedReceiptLineId: string;
  readonly declared: string;
  readonly received: string;
  readonly closed: string;
  readonly stillExpected: string;
  readonly unit: string;
  readonly keptOpenSince: string | null;
}

export interface StillExpectedRead {
  /** True when a part was confirmed before progress rows existed: nothing more is expected. */
  readonly beforeThisChange: boolean;
  readonly lines: readonly StillExpectedLine[];
}

export interface RecomputeExpectedReceiptProgress {
  readonly lines: readonly StillExpectedLine[];
  readonly status: string;
  readonly auditedRows: readonly AuditedRow[];
}

interface DeclaredLine {
  readonly id: string;
  readonly purchaseOrderLineId: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

interface TimedLineEvent {
  readonly at: Date;
  readonly id: string;
  readonly event: LineProgressEvent;
}

function quantityText(value: string): string {
  return plainString(parseDecimal(value));
}

function isZero(value: string): boolean {
  return quantityText(value) === '0';
}

function refuseUnlessOpen(receipt: ExpectedReceiptRecord): void {
  if (receipt.status === SUBMITTED || receipt.status === RECEIVED) {
    return;
  }
  throw invalid(
    'expectedReceiptId',
    `Expected receipt ${receipt.id} is ${receipt.status} and cannot be recomputed.`,
  );
}

function partEventOf(part: ConfirmedPart, orderLineId: string): LineProgressEvent | null {
  const quantity = part.byOrderLine.get(orderLineId);
  if (!quantity) {
    return null;
  }
  return { kind: 'part', counted: quantity.countedValue, keptOpen: quantity.keptOpenValue };
}

/** What happened to a line of an expected receipt, oldest first. The id is that of the part or closure. */
export function timedEventsOf(
  line: DeclaredLine,
  parts: readonly ConfirmedPart[],
  closures: readonly ClosureRecord[],
): TimedLineEvent[] {
  const timed: TimedLineEvent[] = [];
  for (const part of parts) {
    const event = partEventOf(part, line.purchaseOrderLineId);
    if (event) {
      timed.push({ at: part.confirmedAt, id: part.goodsReceiptId, event });
    }
  }
  for (const closure of closures) {
    if (closure.expectedReceiptLineId === line.id) {
      timed.push({
        at: closure.createdAt,
        id: closure.id,
        event: { kind: 'closing', quantity: closure.quantityValue },
      });
    }
  }
  return timed.sort(
    (left, right) => left.at.getTime() - right.at.getTime() || left.id.localeCompare(right.id),
  );
}

function keptOpenSinceOf(input: {
  declared: string;
  parts: readonly ConfirmedPart[];
  events: readonly TimedLineEvent[];
  stillExpected: string;
}): string | null {
  const { declared, parts, events, stillExpected } = input;
  if (isZero(stillExpected)) {
    return null;
  }
  const folded: LineProgressEvent[] = [];
  let eventIndex = 0;
  for (const part of parts) {
    while (
      eventIndex < events.length &&
      events[eventIndex]?.at.getTime() <= part.confirmedAt.getTime()
    ) {
      const next = events[eventIndex];
      if (next) {
        folded.push(next.event);
      }
      eventIndex += 1;
    }
    if (!isZero(foldLineProgress(declared, folded).stillExpected)) {
      return part.confirmedOn;
    }
  }
  return null;
}

function progressOfLine(
  line: DeclaredLine,
  parts: readonly ConfirmedPart[],
  closures: readonly ClosureRecord[],
): LineProgressValues {
  const timed = timedEventsOf(line, parts, closures);
  const folded = foldLineProgress(
    line.quantityValue,
    timed.map((item) => item.event),
  );
  return {
    expectedReceiptLineId: line.id,
    declaredValue: folded.declared,
    receivedValue: folded.received,
    closedValue: folded.closed,
    stillExpectedValue: folded.stillExpected,
    unit: line.quantityUnit,
    keptOpenSince: keptOpenSinceOf({
      declared: line.quantityValue,
      parts,
      events: timed,
      stillExpected: folded.stillExpected,
    }),
  };
}

function lineOf(values: LineProgressValues): StillExpectedLine {
  return {
    expectedReceiptLineId: values.expectedReceiptLineId,
    declared: quantityText(values.declaredValue),
    received: quantityText(values.receivedValue),
    closed: quantityText(values.closedValue),
    stillExpected: quantityText(values.stillExpectedValue),
    unit: values.unit,
    keptOpenSince: values.keptOpenSince,
  };
}

function sameProgress(stored: LineProgressRecord, next: LineProgressValues): boolean {
  return (
    quantityText(stored.declaredValue) === quantityText(next.declaredValue) &&
    quantityText(stored.receivedValue) === quantityText(next.receivedValue) &&
    quantityText(stored.closedValue) === quantityText(next.closedValue) &&
    quantityText(stored.stillExpectedValue) === quantityText(next.stillExpectedValue) &&
    stored.unit === next.unit &&
    stored.keptOpenSince === next.keptOpenSince
  );
}

function progressUnchanged(
  stored: readonly LineProgressRecord[],
  next: readonly LineProgressValues[],
): boolean {
  if (stored.length !== next.length) {
    return false;
  }
  const byLine = new Map(stored.map((row) => [row.expectedReceiptLineId, row]));
  return next.every((line) => {
    const row = byLine.get(line.expectedReceiptLineId);
    return row !== undefined && sameProgress(row, line);
  });
}

function nothingStillExpected(lines: readonly LineProgressValues[]): boolean {
  return lines.length > 0 && lines.every((line) => isZero(line.stillExpectedValue));
}

function progressAudit(row: LineProgressRecord, action: 'insert' | 'update'): AuditedRow {
  return {
    entity: PROGRESS_ENTITY,
    entityId: row.id,
    action,
    branchId: row.branchId,
    fields: [
      { field: 'expected_receipt_line_id', after: row.expectedReceiptLineId },
      { field: 'still_expected_value', after: row.stillExpectedValue },
      { field: 'kept_open_since', after: row.keptOpenSince },
    ],
  };
}

function declaredRead(lines: readonly DeclaredLine[]): StillExpectedRead {
  return {
    beforeThisChange: false,
    lines: lines.map((line) => ({
      expectedReceiptLineId: line.id,
      declared: quantityText(line.quantityValue),
      received: '0',
      closed: '0',
      stillExpected: quantityText(line.quantityValue),
      unit: line.quantityUnit,
      keptOpenSince: null,
    })),
  };
}

function countedOf(line: DeclaredLine, parts: readonly ConfirmedPart[]): string {
  let counted = parseDecimal('0');
  for (const part of parts) {
    const quantity = part.byOrderLine.get(line.purchaseOrderLineId);
    if (quantity) {
      counted = counted.plus(parseDecimal(quantity.countedValue));
    }
  }
  return plainString(counted);
}

function beforeChangeRead(
  lines: readonly DeclaredLine[],
  parts: readonly ConfirmedPart[],
): StillExpectedRead {
  return {
    beforeThisChange: true,
    lines: lines.map((line) => ({
      expectedReceiptLineId: line.id,
      declared: quantityText(line.quantityValue),
      received: countedOf(line, parts),
      closed: '0',
      stillExpected: '0',
      unit: line.quantityUnit,
      keptOpenSince: null,
    })),
  };
}

/**
 * What is still expected on an expected receipt. A delivery confirmed before progress rows
 * existed has none: nothing is still expected. With no confirmed part, the declared quantities
 * are still expected. A supplier read uses this stored progress, never a recompute.
 */
export async function readStillExpected(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<StillExpectedRead> {
  const declared = await findDeclaredLinesOf(tx, expectedReceiptId);
  const stored = await findProgressOf(tx, expectedReceiptId);
  if (stored.length > 0) {
    return {
      beforeThisChange: false,
      lines: stored.map((row) =>
        lineOf({
          expectedReceiptLineId: row.expectedReceiptLineId,
          declaredValue: row.declaredValue,
          receivedValue: row.receivedValue,
          closedValue: row.closedValue,
          stillExpectedValue: row.stillExpectedValue,
          unit: row.unit,
          keptOpenSince: row.keptOpenSince,
        }),
      ),
    };
  }
  const parts = await findConfirmedPartsOf(tx, expectedReceiptId);
  if (parts.length > 0) {
    return beforeChangeRead(declared, parts);
  }
  return declaredRead(declared);
}

async function writeStatusIfNeeded(
  tx: AppDatabase,
  change: {
    receipt: ExpectedReceiptRecord;
    lines: readonly LineProgressValues[];
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const { receipt, lines, stamp } = change;
  if (!nothingStillExpected(lines) || receipt.status === RECEIVED) {
    return [];
  }
  const written = await changeExpectedReceiptRow(tx, {
    current: receipt,
    change: { status: RECEIVED },
    stamp,
  });
  if (written === 'conflict') {
    throw versionConflict(receipt);
  }
  return [
    {
      entity: RECEIPT_ENTITY,
      entityId: receipt.id,
      action: 'update',
      branchId: receipt.branchId,
      fields: [{ field: 'status', before: receipt.status, after: RECEIVED }],
    },
  ];
}

/**
 * Rebuilds the progress of an expected receipt from its confirmed parts and line closures, and
 * sets the status to `received` when nothing is still expected. Parts confirmed at the same
 * instant are ordered by goods receipt id. Call it in the buyer's command, never in a supplier
 * read: a supplier session cannot see kept-open discrepancies.
 */
export async function recomputeExpectedReceiptProgress(
  tx: AppDatabase,
  input: { expectedReceiptId: string; version: number; stamp: WriteStamp },
): Promise<RecomputeExpectedReceiptProgress> {
  const receipt = await findExpectedReceiptForUpdate(tx, input.expectedReceiptId);
  if (!receipt) {
    throw notFound('Expected receipt', input.expectedReceiptId);
  }
  refuseUnlessOpen(receipt);
  if (receipt.version !== input.version) {
    throw versionConflict(receipt);
  }
  const declared = await findDeclaredLinesOf(tx, receipt.id);
  const parts = await findConfirmedPartsOf(tx, receipt.id);
  if (parts.length === 0) {
    return { lines: declaredRead(declared).lines, status: receipt.status, auditedRows: [] };
  }
  const closures = await findClosuresOf(tx, receipt.id);
  const next = declared.map((line) => progressOfLine(line, parts, closures));
  const stored = await findProgressOf(tx, receipt.id);
  const statusAfter = nothingStillExpected(next) ? RECEIVED : receipt.status;
  if (progressUnchanged(stored, next) && statusAfter === receipt.status) {
    return { lines: next.map(lineOf), status: receipt.status, auditedRows: [] };
  }
  const auditedRows: AuditedRow[] = [];
  if (!progressUnchanged(stored, next) && next.length > 0) {
    const written = await replaceProgress(tx, {
      expectedReceipt: receipt,
      lines: next,
      stamp: input.stamp,
    });
    const storedIds = new Set(stored.map((row) => row.expectedReceiptLineId));
    for (const row of written) {
      auditedRows.push(
        progressAudit(row, storedIds.has(row.expectedReceiptLineId) ? 'update' : 'insert'),
      );
    }
  }
  auditedRows.push(
    ...(await writeStatusIfNeeded(tx, { receipt, lines: next, stamp: input.stamp })),
  );
  return { lines: next.map(lineOf), status: statusAfter, auditedRows };
}
