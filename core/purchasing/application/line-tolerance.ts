import { dueQuantity } from '../domain/line-difference';
import {
  checkClosedShortageTolerance,
  checkLossTolerance,
  checkReceiptTolerance,
  checkUsableTolerance,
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
 * `result` judges the count only, so it can be `within` while `needsApproval` is true: short, damaged
 * and wrong goods are also added up, on this goods receipt and over all parts of the delivery.
 */
export function checkLineTolerance(
  line: GoodsReceiptLineRecord,
  basis: { entries: readonly AcceptedLine[]; closedShortages: ClosedShortages },
): ToleranceCheck {
  const lossBefore = basis.closedShortages.get(line.purchaseOrderLineId);
  const isOnExpectedReceipt = lossBefore !== undefined;
  const count = sumLotsOfOrderLine(basis.entries, line.purchaseOrderLineId);
  const alone = checkReceiptTolerance({
    orderLineOpen: line.openValue,
    stillExpected: isOnExpectedReceipt ? line.expectedValue : null,
    counted: count.counted,
    keptOpen: count.keptOpen,
  });
  const quantityCheck =
    alone.needsApproval || !isOnExpectedReceipt ? alone : checkClosedShortageTolerance(lossBefore);
  const due = dueQuantity(line.expectedValue, line.openValue);
  const { damagedOrWrong } = count;
  const lossNeedsApproval =
    isOnExpectedReceipt && checkLossTolerance({ ...lossBefore, damagedOrWrong }).needsApproval;
  return {
    ...quantityCheck,
    needsApproval:
      quantityCheck.needsApproval ||
      checkUsableTolerance(due, count).needsApproval ||
      lossNeedsApproval,
  };
}
