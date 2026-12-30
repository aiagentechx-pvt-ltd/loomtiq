import { parseDecimal, plainString } from '@loomtiq/decimal';
import { dueQuantity } from '../domain/line-difference';
import {
  checkClosedShortageTolerance,
  checkLossTolerance,
  checkReceiptTolerance,
  checkUsableTolerance,
  closedInAll,
  lossAsShortage,
  lostOfDue,
  type LineLoss,
  type ToleranceCheck,
} from '../domain/receipt-tolerance';
import type { GoodsReceiptLineRecord } from '../infra/goods-receipt-repository';
import { sumLotsOfOrderLine, type AcceptedLine } from './accepted-lines';
import type { ClosedShortages } from './closed-shortages';

type JudgedLine = Pick<GoodsReceiptLineRecord, 'expectedValue' | 'openValue' | 'unit'>;

/** One check of a line, with what a refusal says when it asks for a second person. */
interface CauseCheck {
  readonly check: ToleranceCheck;
  readonly cause: string;
}

export interface LineToleranceCheck extends ToleranceCheck {
  /** Why the line needs a second person, with the quantities. Null when it needs none. */
  readonly approvalCause: string | null;
}

/** The check of the count alone. Too much is judged against the open quantity, too little against the expected one. */
function countCheck(
  { expectedValue, openValue, unit }: JudgedLine,
  count: { counted: string; keptOpen: string },
  isOnExpectedReceipt: boolean,
): CauseCheck {
  const check = checkReceiptTolerance({
    orderLineOpen: openValue,
    stillExpected: isOnExpectedReceipt ? expectedValue : null,
    counted: count.counted,
    keptOpen: count.keptOpen,
  });
  const basis =
    isOnExpectedReceipt && check.result !== 'over'
      ? `${textOf(expectedValue, unit)} expected`
      : `${textOf(openValue, unit)} open on the order line`;
  const keptOpen = parseDecimal(count.keptOpen).isZero()
    ? ''
    : `, ${textOf(count.keptOpen, unit)} kept open`;
  return { check, cause: `the count: ${textOf(count.counted, unit)} counted${keptOpen}, ${basis}` };
}

/** The checks over all parts of a delivery: the shortages alone, then with the damaged and wrong goods. */
function partsChecks(loss: LineLoss, unit: string): { shortage: CauseCheck; loss: CauseCheck } {
  const ofDeclared = `of ${textOf(loss.declared, unit)} declared, over all parts of the delivery`;
  return {
    shortage: {
      check: checkClosedShortageTolerance(loss),
      cause: `the count: ${textOf(closedInAll(loss), unit)} short ${ofDeclared}`,
    },
    loss: {
      check: checkLossTolerance(loss),
      cause: `short, damaged and wrong goods: ${textOf(closedInAll(lossAsShortage(loss)), unit)} ${ofDeclared}`,
    },
  };
}

function textOf(value: string, unit: string): string {
  return `${plainString(parseDecimal(value))} ${unit}`;
}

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
): LineToleranceCheck {
  const { unit } = line;
  const sums = sumLotsOfOrderLine(basis.entries, line.purchaseOrderLineId);
  const lossBefore = basis.closedShortages.get(line.purchaseOrderLineId);
  const count = countCheck(line, sums, lossBefore !== undefined);
  const parts =
    lossBefore && partsChecks({ ...lossBefore, damagedOrWrong: sums.damagedOrWrong }, unit);
  const due = dueQuantity(line.expectedValue, line.openValue);
  const usable: CauseCheck = {
    check: checkUsableTolerance(due, sums),
    cause: `short, damaged and wrong goods: ${textOf(lostOfDue(due, sums), unit)} of ${textOf(due, unit)} due`,
  };
  const quantityCheck = count.check.needsApproval || !parts ? count : parts.shortage;
  // The refusal names the first check that is beyond: the count, then what this goods receipt loses,
  // then what all parts lost.
  const beyond = [quantityCheck, usable, ...(parts ? [parts.loss] : [])].find(
    ({ check }) => check.needsApproval,
  );
  return {
    ...quantityCheck.check,
    needsApproval: beyond !== undefined,
    approvalCause: beyond?.cause ?? null,
  };
}
