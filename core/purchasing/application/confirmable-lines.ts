import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { differenceNeedsDiscrepancy } from '../domain/line-difference';
import { goodsReceiptApprove } from '../domain/permissions';
import type { GoodsReceiptLineRecord } from '../infra/goods-receipt-repository';
import type { OrderLineRecord } from '../infra/purchase-order-repository';
import {
  discrepancyLinesOf,
  lotsOfOrderLine,
  sumLotsOfOrderLine,
  type AcceptedLine,
} from './accepted-lines';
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
  lines.forEach(({ line }, index) => {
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
    if (lacksDiscrepancy(line, lines)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    if (checkLineTolerance(line, { entries: lines, closedShortages }).needsApproval) {
      assertApproved(field, approval);
    }
  });
}

/**
 * True when the order line of this line differs from what was expected and no discrepancy says why.
 * Its lots are looked at together: each alone would look short of the whole order line.
 */
function lacksDiscrepancy(line: GoodsReceiptLineRecord, entries: readonly AcceptedLine[]): boolean {
  const orderLineId = line.purchaseOrderLineId;
  const { counted } = sumLotsOfOrderLine(entries, orderLineId);
  const discrepancies = lotsOfOrderLine(entries, orderLineId).flatMap((lot) => lot.discrepancies);
  return differenceNeedsDiscrepancy(line.expectedValue, counted, discrepancyLinesOf(discrepancies));
}

function assertApproved(field: string, approval: Approval): void {
  if (!approval.granted.has(APPROVE)) {
    throw invalid(field, purchasingCommandErrors.approvalRequired.message);
  }
  if (approval.actorId === approval.lastSavedBy) {
    throw invalid(field, purchasingCommandErrors.samePersonApproval.message);
  }
}
