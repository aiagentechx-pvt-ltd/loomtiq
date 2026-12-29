import { keptOpenQuantity } from '../domain/kept-open';
import {
  checkClosedShortageTolerance,
  checkReceiptTolerance,
  type ToleranceCheck,
} from '../domain/receipt-tolerance';
import { discrepancyLinesOf, type AcceptedLine } from './accepted-lines';
import type { ClosedShortages } from './closed-shortages';

/**
 * Judges a stored line of a goods receipt. The confirm and the read both ask here, so the screen never
 * asks for a second person when the confirm does not. `closedShortages` holds the order lines
 * that the expected receipt names. A line that is within the tolerance alone is judged once more with
 * the shortages closed on its order line before (ADR-0025, amendment of 25 Dec 2026, R6).
 */
export function checkLineTolerance(
  { line, discrepancies }: AcceptedLine,
  closedShortages: ClosedShortages,
): ToleranceCheck {
  const shortage = closedShortages.get(line.purchaseOrderLineId);
  const isOnExpectedReceipt = shortage !== undefined;
  const alone = checkReceiptTolerance({
    orderLineOpen: line.openValue,
    stillExpected: isOnExpectedReceipt ? line.expectedValue : null,
    counted: line.countedValue,
    keptOpen: keptOpenQuantity(discrepancyLinesOf(discrepancies)),
  });
  return alone.needsApproval || !isOnExpectedReceipt
    ? alone
    : checkClosedShortageTolerance(shortage);
}
