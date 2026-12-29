import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { AppDatabase } from '@loomtiq/db';
import { keptOpenQuantity } from '../domain/kept-open';
import { foldLineProgress, type LineProgressEvent } from '../domain/line-progress';
import type { ClosedShortage } from '../domain/receipt-tolerance';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { findClosuresOf } from '../infra/line-closure-repository';
import { findConfirmedPartsOf, findDeclaredLinesOf } from '../infra/line-progress-facts';
import { discrepancyLinesOf, type AcceptedLine } from './accepted-lines';
import { timedEventsOf } from './line-progress';

/**
 * For each order line that the goods receipt counts and its expected receipt names: what was closed
 * before, and what this goods receipt closes. A line with nothing short has an entry too, closing 0,
 * because a missing entry means that the expected receipt does not name the order line.
 */
export type ClosedShortages = ReadonlyMap<string, ClosedShortage>;

/** What the goods receipt counts and keeps open of an order line, over all its lots. */
function ownPartEventOf(entries: readonly AcceptedLine[], orderLineId: string): LineProgressEvent {
  const ofOrderLine = entries.filter(({ line }) => line.purchaseOrderLineId === orderLineId);
  const sumOf = (quantityOf: (entry: AcceptedLine) => string) =>
    ofOrderLine.reduce((total, entry) => addDecimal(total, quantityOf(entry)), '0');
  return {
    kind: 'part',
    counted: sumOf(({ line }) => line.countedValue),
    keptOpen: sumOf(({ discrepancies }) => keptOpenQuantity(discrepancyLinesOf(discrepancies))),
  };
}

/** All that happened to a line before this goods receipt: everything so far, while it is a draft. */
function eventsBefore(
  goodsReceiptId: string,
  timed: ReturnType<typeof timedEventsOf>,
): LineProgressEvent[] {
  const ownPlace = timed.findIndex(({ id }) => id === goodsReceiptId);
  const before = ownPlace < 0 ? timed : timed.slice(0, ownPlace);
  return before.map(({ event }) => event);
}

/** Worked out by the same fold that writes the progress, so the two cannot disagree. */
export async function findClosedShortages(
  tx: AppDatabase,
  receipt: Pick<GoodsReceiptRecord, 'id' | 'expectedReceiptId'>,
  entries: readonly AcceptedLine[],
): Promise<ClosedShortages> {
  const { id: goodsReceiptId, expectedReceiptId } = receipt;
  if (expectedReceiptId === null) {
    return new Map();
  }
  const declaredLines = await findDeclaredLinesOf(tx, expectedReceiptId);
  const parts = await findConfirmedPartsOf(tx, expectedReceiptId);
  const closures = await findClosuresOf(tx, expectedReceiptId);
  const countedOrderLineIds = new Set(entries.map(({ line }) => line.purchaseOrderLineId));
  return new Map(
    declaredLines
      .filter((line) => countedOrderLineIds.has(line.purchaseOrderLineId))
      .map((line) => {
        const { quantityValue: declared, purchaseOrderLineId } = line;
        const before = eventsBefore(goodsReceiptId, timedEventsOf(line, parts, closures));
        const ownPart = ownPartEventOf(entries, purchaseOrderLineId);
        const alreadyClosed = foldLineProgress(declared, before).closed;
        const closedAfter = foldLineProgress(declared, [...before, ownPart]).closed;
        const closing = subtractDecimal(closedAfter, alreadyClosed);
        return [purchaseOrderLineId, { declared, alreadyClosed, closing }];
      }),
  );
}
