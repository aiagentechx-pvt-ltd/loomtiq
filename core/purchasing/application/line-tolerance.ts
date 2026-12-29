import {
  checkClosedShortageTolerance,
  checkReceiptTolerance,
  type ToleranceCheck,
} from '../domain/receipt-tolerance';
import type { GoodsReceiptLineRecord } from '../infra/goods-receipt-repository';
import { sumLotsOfOrderLine, type AcceptedLine } from './accepted-lines';
import type { ClosedShortages } from './closed-shortages';

/**
 * Judges a stored line of a goods receipt. The confirm and the read both ask here, so the screen never
 * asks for a second person when the confirm does not. An order line counted on several lines, one for
 * each lot, is judged by their sum, so each of its lines gets the same answer: judged one by one, two
 * lots could each pass and together be far too much. An order line that is within the tolerance alone
 * is judged once more with the shortages closed on it before (ADR-0025, amendment of 25 Dec 2026, R6).
 */
export function checkLineTolerance(
  line: GoodsReceiptLineRecord,
  basis: { entries: readonly AcceptedLine[]; closedShortages: ClosedShortages },
): ToleranceCheck {
  const shortage = basis.closedShortages.get(line.purchaseOrderLineId);
  const isOnExpectedReceipt = shortage !== undefined;
  const alone = checkReceiptTolerance({
    orderLineOpen: line.openValue,
    stillExpected: isOnExpectedReceipt ? line.expectedValue : null,
    ...sumLotsOfOrderLine(basis.entries, line.purchaseOrderLineId),
  });
  return alone.needsApproval || !isOnExpectedReceipt
    ? alone
    : checkClosedShortageTolerance(shortage);
}
