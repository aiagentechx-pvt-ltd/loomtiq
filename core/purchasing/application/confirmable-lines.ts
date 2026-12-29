import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { takesOffMoreThanCounted } from '../domain/accepted-quantity';
import {
  acceptsTooMuchUnexplained,
  claimsMoreThanMissing,
  differenceNeedsDiscrepancy,
  type ExplainedCount,
} from '../domain/line-difference';
import { goodsReceiptApprove } from '../domain/permissions';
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
const needsExcess =
  'More would be accepted than is expected or open on the order line. Record an excess discrepancy for all that is too much.';
const claimsTooMuch =
  'More is claimed as short than is missing now. Accept that shortage instead of claiming it, then claim only what is still missing.';
const takesOffTooMuch =
  'The discrepancies take off more than this lot counted. Correct the count or the discrepancies of this lot.';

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
    if (losesPartOfReturn(entry, lines)) {
      throw invalid(`${field}.discrepancies`, takesOffTooMuch);
    }
    const count = explainedCountOf(line.purchaseOrderLineId, lines);
    if (differenceNeedsDiscrepancy(line.expectedValue, count)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    const limits = [line.expectedValue, line.openValue];
    if (limits.some((limit) => acceptsTooMuchUnexplained(limit, count))) {
      throw invalid(`${field}.discrepancies`, needsExcess);
    }
    if (claimsMoreThanMissing(line.expectedValue, count)) {
      throw invalid(`${field}.discrepancies`, claimsTooMuch);
    }
    if (checkLineTolerance(line, { entries: lines, closedShortages }).needsApproval) {
      assertApproved(field, approval);
    }
  });
}

/** The count of an order line over all its lots: each alone would look short of the whole line. */
function explainedCountOf(orderLineId: string, entries: readonly AcceptedLine[]): ExplainedCount {
  const discrepancies = lotsOfOrderLine(entries, orderLineId).flatMap((lot) => lot.discrepancies);
  return {
    counted: sumLotsOfOrderLine(entries, orderLineId).counted,
    discrepancies: discrepancyLinesOf(discrepancies),
  };
}

/**
 * True when a lot takes off more than it counted while other lots of its order line are posted. A lot
 * never posts below zero, so the rest would be taken off nowhere and too much would reach stock. An
 * order line with one lot has no other lot to post too much.
 */
function losesPartOfReturn(
  { line, discrepancies }: AcceptedLine,
  entries: readonly AcceptedLine[],
): boolean {
  return (
    lotsOfOrderLine(entries, line.purchaseOrderLineId).length > 1 &&
    takesOffMoreThanCounted(line.countedValue, discrepancyLinesOf(discrepancies))
  );
}

function assertApproved(field: string, approval: Approval): void {
  if (!approval.granted.has(APPROVE)) {
    throw invalid(field, purchasingCommandErrors.approvalRequired.message);
  }
  if (approval.actorId === approval.lastSavedBy) {
    throw invalid(field, purchasingCommandErrors.samePersonApproval.message);
  }
}
