import type { Quantity, StockMovedEvent } from '@loomtiq/contracts';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { OutboundRecordProblem } from './outbound-record-problem';

type EventLine = StockMovedEvent['lines'][number];

export interface GoodsReceiptLineOfEvent {
  readonly lineNumber: number;
  readonly itemId: string;
  readonly toLocationId: string;
  /** What was posted. Zero when the line took nothing in. */
  readonly acceptedQuantity: Quantity;
  /** Scanned units. Each was posted as its own movement line; a line without units as one. */
  readonly unitCount: number;
  readonly purchaseOrder: { readonly id: string; readonly number: string | null };
  readonly purchaseOrderLineId: string;
}

/** The confirmed goods receipt a movement came from, with its lines in their own order. */
export interface GoodsReceiptOfEvent {
  readonly id: string;
  readonly number: string;
  readonly movementId: string;
  readonly supplier: { readonly id: string; readonly code: string };
  readonly lines: readonly GoodsReceiptLineOfEvent[];
}

interface OrderLink {
  readonly id: string;
  readonly number: string | null;
  readonly lineId: string;
}

function assertPostedFor(
  receipt: GoodsReceiptOfEvent,
  receiptLine: GoodsReceiptLineOfEvent,
  posted: readonly EventLine[],
): void {
  const { acceptedQuantity: accepted, itemId, toLocationId } = receiptLine;
  const sameStock = posted.every(
    (line) =>
      line.itemId === itemId &&
      line.to.locationId === toLocationId &&
      line.quantity.unit === accepted.unit,
  );
  const total = posted.reduce((sum, line) => addDecimal(sum, line.quantity.value), '0');
  if (!sameStock || compareDecimal(total, accepted.value) !== 0) {
    throw new OutboundRecordProblem(
      `Line ${receiptLine.lineNumber} of goods receipt ${receipt.number} accepted ${accepted.value} ${accepted.unit}, which is not what the movement posted for it.`,
    );
  }
}

/**
 * The purchase order line of each movement line, by the movement line's id. A confirm posts the
 * receipt's lines in order, so they are matched by position, and the match is checked.
 */
export function orderLinksOf(
  event: StockMovedEvent,
  receipt: GoodsReceiptOfEvent,
): ReadonlyMap<string, OrderLink> {
  if (receipt.movementId !== event.movementId) {
    throw new OutboundRecordProblem(
      `Goods receipt ${receipt.number} was posted by movement ${receipt.movementId}, not by movement ${event.movementId}.`,
    );
  }
  const unmatched = [...event.lines].sort((left, right) => left.lineNumber - right.lineNumber);
  const links = new Map<string, OrderLink>();
  for (const receiptLine of receipt.lines) {
    if (compareDecimal(receiptLine.acceptedQuantity.value, '0') === 0) {
      continue;
    }
    const posted = unmatched.splice(0, Math.max(receiptLine.unitCount, 1));
    assertPostedFor(receipt, receiptLine, posted);
    for (const line of posted) {
      links.set(line.lineId, {
        ...receiptLine.purchaseOrder,
        lineId: receiptLine.purchaseOrderLineId,
      });
    }
  }
  const [extra] = unmatched;
  if (extra) {
    throw new OutboundRecordProblem(
      `Line ${extra.lineNumber} of the movement is not on goods receipt ${receipt.number}.`,
    );
  }
  return links;
}
