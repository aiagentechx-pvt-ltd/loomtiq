import { keptOpenQuantity } from '../domain/kept-open';
import { checkReceiptTolerance, type ToleranceCheck } from '../domain/receipt-tolerance';
import { discrepancyLinesOf, type AcceptedLine } from './accepted-lines';

/**
 * Judges a stored line of a goods receipt. The confirm and the read both ask here, so the screen never
 * asks for a second person when the confirm does not. `declaredOrderLines` holds the order lines that
 * the expected receipt names.
 */
export function checkLineTolerance(
  { line, discrepancies }: AcceptedLine,
  declaredOrderLines: ReadonlySet<string>,
): ToleranceCheck {
  return checkReceiptTolerance({
    orderLineOpen: line.openValue,
    stillExpected: declaredOrderLines.has(line.purchaseOrderLineId) ? line.expectedValue : null,
    counted: line.countedValue,
    keptOpen: keptOpenQuantity(discrepancyLinesOf(discrepancies)),
  });
}
