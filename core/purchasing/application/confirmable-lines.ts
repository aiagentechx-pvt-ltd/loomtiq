import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { takesOffMoreThanCounted } from '../domain/accepted-quantity';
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
const needsExcess =
  'More was counted than is open on the order line. Record an excess discrepancy for it.';
const takesOffTooMuch =
  'The discrepancies take off more than this lot counted. Record them on the lot that holds the goods.';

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
    if (lacksDiscrepancy(line, lines)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    const tolerance = checkLineTolerance(line, { entries: lines, closedShortages });
    if (tolerance.result === 'over' && !hasExcess(line, lines)) {
      throw invalid(`${field}.discrepancies`, needsExcess);
    }
    if (tolerance.needsApproval) {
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

/** True when a lot of the line's order line has an excess on record. */
function hasExcess(line: GoodsReceiptLineRecord, entries: readonly AcceptedLine[]): boolean {
  return lotsOfOrderLine(entries, line.purchaseOrderLineId).some(({ discrepancies }) =>
    discrepancies.some(({ kind }) => kind === 'excess'),
  );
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
