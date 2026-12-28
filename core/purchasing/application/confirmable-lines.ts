import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { keptOpenQuantity } from '../domain/kept-open';
import { differenceNeedsDiscrepancy } from '../domain/line-difference';
import { goodsReceiptApprove } from '../domain/permissions';
import { checkReceiptTolerance } from '../domain/receipt-tolerance';
import type { OrderLineRecord } from '../infra/purchase-order-repository';
import type { AcceptedLine } from './accepted-lines';
import { invalid } from './errors';
import { assertKeptOpenFits } from './kept-open-check';

const APPROVE = permissionKey(goodsReceiptApprove);
const needsDiscrepancy = 'A difference from the expected quantity needs a discrepancy.';

interface Approval {
  readonly granted: ReadonlySet<string>;
  readonly actorId: string;
  readonly lastSavedBy: string;
}

/**
 * Everything that can stop a confirm, checked before a number is taken or stock is posted.
 * `declaredOrderLineIds` are the order lines that the expected receipt names.
 */
export function assertConfirmable(
  lines: readonly AcceptedLine[],
  basis: { orderLines: readonly OrderLineRecord[]; declaredOrderLineIds: ReadonlySet<string> },
  approval: Approval,
): void {
  lines.forEach(({ line, discrepancies }, index) => {
    const field = `lines.${index}`;
    const orderLine = basis.orderLines.find(
      (candidate) => candidate.id === line.purchaseOrderLineId,
    );
    if (orderLine?.orderStatus !== 'confirmed') {
      throw invalid(field, purchasingCommandErrors.purchaseOrderNotOpen.message);
    }
    if (orderLine.status !== 'open') {
      throw invalid(field, purchasingCommandErrors.purchaseOrderLineClosed.message);
    }
    const parts = discrepancies.map((entry) => ({
      kind: entry.kind,
      quantity: entry.quantityValue,
      disposition: entry.disposition,
    }));
    if (differenceNeedsDiscrepancy(line.expectedValue, line.countedValue, parts)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    assertKeptOpenFits(field, {
      expected: line.expectedValue,
      counted: line.countedValue,
      discrepancies: parts,
    });
    const tolerance = checkReceiptTolerance({
      orderLineOpen: line.openValue,
      stillExpected: basis.declaredOrderLineIds.has(orderLine.id) ? line.expectedValue : null,
      counted: line.countedValue,
      keptOpen: keptOpenQuantity(parts),
    });
    if (tolerance.needsApproval) {
      assertApproved(field, approval);
    }
  });
}

function assertApproved(field: string, approval: Approval): void {
  if (!approval.granted.has(APPROVE)) {
    throw invalid(field, purchasingCommandErrors.approvalRequired.message);
  }
  if (approval.actorId === approval.lastSavedBy) {
    throw invalid(field, purchasingCommandErrors.samePersonApproval.message);
  }
}
