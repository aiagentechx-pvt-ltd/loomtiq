import { permissionKey } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import {
  claimedArrivals,
  claimedShortage,
  recordedExcess,
  takesOffMoreThanCounted,
} from '../domain/accepted-quantity';
import {
  claimableShortage,
  differenceNeedsDiscrepancy,
  dueQuantity,
  recordableExcess,
  unclaimedDue,
  unexplainedExcess,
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
import { claimsTooMuch, type OpenClaims } from './claimed-shortage';
import type { ClosedShortages } from './closed-shortages';
import { invalid, refuseWith } from './errors';
import { assertKeptOpenFits } from './kept-open-check';
import { checkLineTolerance } from './line-tolerance';
import type { StillExpectedByOrderLine } from './still-expected';

const APPROVE = permissionKey(goodsReceiptApprove);
const NOTHING = '0';
const needsDiscrepancy = 'A difference from the expected quantity needs a discrepancy.';
const needsExcess = (unrecorded: string) =>
  `More would be accepted than is expected or open on the order line. Record an excess discrepancy for all that is too much: ${unrecorded} more.`;
const excessTooLarge = (recorded: string, recordable: string) =>
  `More is on record as excess than there is above what is due, without the damaged and wrong goods: ${recorded} recorded, at most ${recordable} possible. Correct the count, or remove the entry: goods sent back for another reason are damaged or wrong.`;
const takesOffTooMuch =
  'The discrepancies take off more than this lot counted. Correct the count or the discrepancies of this lot.';
const claimLess =
  'Accept that shortage instead of claiming it, then claim only what is still missing.';
const claimsUncounted = (claimed: string, counted: string) =>
  `More goods are claimed as damaged, wrong or excess than this lot counted: ${claimed} claimed, ${counted} counted. Correct the count, or change an entry to Return.`;

interface Approval {
  readonly granted: ReadonlySet<string>;
  readonly actorId: string;
  readonly lastSavedBy: string;
}

/**
 * Everything that can stop a confirm, checked before a number is taken or stock is posted.
 * `stillExpected` and `closedShortages` hold the order lines that the expected receipt names,
 * `openClaims` those with an earlier claim that is still open.
 */
export function assertConfirmable(
  lines: readonly AcceptedLine[],
  basis: {
    orderLines: readonly OrderLineRecord[];
    stillExpected: StillExpectedByOrderLine;
    closedShortages: ClosedShortages;
    openClaims: OpenClaims;
  },
  approval: Approval,
): void {
  assertKeptOpenFits(
    lines.map(({ line, discrepancies }) => ({ ...line, discrepancies })),
    basis.stillExpected,
  );
  const { closedShortages, openClaims } = basis;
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
    assertClaimsWereCounted(entry, `${field}.discrepancies`);
    const count = explainedCountOf(line.purchaseOrderLineId, lines);
    if (differenceNeedsDiscrepancy(line.expectedValue, count)) {
      throw invalid(`${field}.discrepancies`, needsDiscrepancy);
    }
    const openClaimed = openClaims.get(line.purchaseOrderLineId) ?? NOTHING;
    assertExcessAndClaimFit({ line, openClaimed }, count, `${field}.discrepancies`);
    const { approvalCause } = checkLineTolerance(line, { entries: lines, closedShortages });
    if (approvalCause !== null) {
      assertApproved(field, approval, approvalCause);
    }
  });
}

/**
 * Refuses a lot that claims more damaged, wrong and excess goods than it counted. A lot alone on its order line may send back
 * more than it counted, because nothing of it is posted, but the supplier is not asked for goods
 * that never came.
 */
function assertClaimsWereCounted({ line, discrepancies }: AcceptedLine, field: string): void {
  const { countedValue, unit } = line;
  const claimed = claimedArrivals(discrepancyLinesOf(discrepancies));
  if (compareDecimal(claimed, countedValue) > 0) {
    const counted = plainString(parseDecimal(countedValue));
    throw invalid(field, claimsUncounted(`${claimed} ${unit}`, `${counted} ${unit}`));
  }
}

/**
 * Refuses to accept more than is due without an excess on record, to claim more than is missing and
 * not claimed earlier (ADR-0025, C5), and to record more as excess than there are good pieces above
 * what is due.
 */
function assertExcessAndClaimFit(
  { line, openClaimed }: { line: AcceptedLine['line']; openClaimed: string },
  count: ExplainedCount,
  field: string,
): void {
  const { expectedValue, openValue, unit } = line;
  const due = dueQuantity(expectedValue, openValue);
  const excess = unexplainedExcess(due, count);
  if (compareDecimal(excess, NOTHING) > 0) {
    throw invalid(field, needsExcess(`${excess} ${unit}`));
  }
  const claimed = claimedShortage(count.discrepancies);
  const unclaimed = unclaimedDue(due, { open: openValue, openClaims: openClaimed });
  const claimable = claimableShortage(unclaimed, count);
  if (compareDecimal(claimed, claimable) > 0) {
    throw invalid(
      field,
      claimsTooMuch({ claimed, claimable, openClaimed, unit, advice: claimLess }),
    );
  }
  const recorded = recordedExcess(count.discrepancies);
  const recordable = recordableExcess(due, count);
  if (compareDecimal(recorded, recordable) > 0) {
    throw invalid(field, excessTooLarge(`${recorded} ${unit}`, `${recordable} ${unit}`));
  }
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

function assertApproved(field: string, approval: Approval, cause: string): void {
  if (!approval.granted.has(APPROVE)) {
    refuseWith(purchasingCommandErrors.approvalRequired, field, cause);
  }
  if (approval.actorId === approval.lastSavedBy) {
    refuseWith(purchasingCommandErrors.samePersonApproval, field, cause);
  }
}
