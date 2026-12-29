import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { differenceNeedsDiscrepancy } from '../domain/line-difference';
import { goodsReceiptApprove } from '../domain/permissions';
import type { OrderLineRecord } from '../infra/purchase-order-repository';
import { discrepancyLinesOf, type AcceptedLine } from './accepted-lines';
import type { ClosedShortages } from './closed-shortages';
import { invalid } from './errors';
import { assertKeptOpenFits } from './kept-open-check';
import { checkLineTolerance } from './line-tolerance';
import type { StillExpectedByOrderLine } from './still-expected';

const APPROVE = permissionKey(goodsReceiptApprove);
const needsDiscrepancy = 'A difference from the expected quantity needs a discrepancy.';

interface Approval {
  readonly granted: ReadonlySet<string>;
  readonly actorId: string;
  readonly lastSavedBy: string;
}

/**
 * Everything that can stop a confirm, checked before a number is taken or stock is posted.
 * `stillExpected` and `closedShortages` hold the order lines that the expected receipt names.
 */
export function assertConfirmable(
  lines: readonly AcceptedLine[],
  basis: {
    orderLines: readonly OrderLineRecord[];
    stillExpected: StillExpectedByOrderLine;
    closedShortages: ClosedShortages;
  },
  approval: Approval,
): void {
  assertKeptOpenFits(
    lines.map(({ line, discrepancies }) => ({ ...line, discrepancies })),
    basis.stillExpected,
  );
  const { closedShortages } = basis;
  lines.forEach((entry, index) => {
    const { line } = entry;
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
    if (
      differenceNeedsDiscrepancy(
        line.expectedValue,
        line.countedValue,
        discrepancyLinesOf(entry.discrepancies),
      )
    ) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    if (checkLineTolerance(line, { entries: lines, closedShortages }).needsApproval) {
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
