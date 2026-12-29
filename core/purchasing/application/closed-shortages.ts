import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { AppDatabase } from '@loomtiq/db';
import { foldLineProgress, type LineProgressEvent } from '../domain/line-progress';
import type { LineLoss } from '../domain/receipt-tolerance';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { findClosuresOf } from '../infra/line-closure-repository';
import {
  findConfirmedPartsOf,
  findDeclaredLinesOf,
  type ConfirmedPart,
} from '../infra/line-progress-facts';
import { sumLotsOfOrderLine, type AcceptedLine } from './accepted-lines';
import { timedEventsOf } from './line-progress';

/**
 * For each order line that the goods receipt counts and its expected receipt names: what was closed
 * before, what earlier parts recorded as damaged or wrong, and what this goods receipt closes. A line
 * with nothing short has an entry too, closing 0, because a missing entry means that the expected
 * receipt does not name the order line.
 */
export type ClosedShortages = ReadonlyMap<string, Omit<LineLoss, 'damagedOrWrong'>>;

/** What these parts recorded as damaged or wrong of an order line. */
export function damagedOrWrongOfParts(
  parts: readonly ConfirmedPart[],
  orderLineId: string,
): string {
  return parts.reduce(
    (total, part) =>
      addDecimal(total, part.byOrderLine.get(orderLineId)?.damagedOrWrongValue ?? '0'),
    '0',
  );
}

/** All that happened to a line before this goods receipt: everything so far, while it is a draft. */
function eventsBefore(
  goodsReceiptId: string,
  timed: ReturnType<typeof timedEventsOf>,
): ReturnType<typeof timedEventsOf> {
  const ownPlace = timed.findIndex(({ id }) => id === goodsReceiptId);
  return ownPlace < 0 ? timed : timed.slice(0, ownPlace);
}

/**
 * Uses the fold that writes the progress, so both add up shortages the same way. Confirms are
 * judged in the order in which they get the expected receipt's lock. A later read orders the parts by
 * the instant their confirm started, so for two confirms that overlapped it can show another part as
 * the one that needed approval.
 */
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
        const timedBefore = eventsBefore(goodsReceiptId, timedEventsOf(line, parts, closures));
        const before = timedBefore.map(({ event }) => event);
        const idsBefore = new Set(timedBefore.map(({ id }) => id));
        const partsBefore = parts.filter((part) => idsBefore.has(part.goodsReceiptId));
        const { counted, keptOpen } = sumLotsOfOrderLine(entries, purchaseOrderLineId);
        const ownPart: LineProgressEvent = { kind: 'part', counted, keptOpen };
        const alreadyClosed = foldLineProgress(declared, before).closed;
        const closedAfter = foldLineProgress(declared, [...before, ownPart]).closed;
        const closing = subtractDecimal(closedAfter, alreadyClosed);
        const alreadyDamagedOrWrong = damagedOrWrongOfParts(partsBefore, purchaseOrderLineId);
        return [purchaseOrderLineId, { declared, alreadyClosed, closing, alreadyDamagedOrWrong }];
      }),
  );
}
