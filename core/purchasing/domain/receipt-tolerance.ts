import type { toleranceResults } from '@loomtiq/contracts';
import {
  addDecimal,
  compareDecimal,
  ExactDecimal,
  parseDecimal,
  subtractDecimal,
} from '@loomtiq/decimal';

type ToleranceResult = (typeof toleranceResults)[number];

export const receiptTolerance = {
  overPercent: '5',
  underPercent: '5',
  approvalBeyond: true,
} as const;

const wholeAsPercent = new ExactDecimal(100);

export interface ToleranceCheck {
  result: ToleranceResult;
  overPercent: string;
  underPercent: string;
  needsApproval: boolean;
}

function toleranceCheckOf(result: ToleranceResult): ToleranceCheck {
  return {
    result,
    overPercent: receiptTolerance.overPercent,
    underPercent: receiptTolerance.underPercent,
    needsApproval: result !== 'within' && receiptTolerance.approvalBeyond,
  };
}

function toleranceResultOf(againstUpper: number, againstLower: number): ToleranceResult {
  if (againstUpper > 0) {
    return 'over';
  }
  return againstLower < 0 ? 'under' : 'within';
}

/** Compares count and open quantity as exact decimals, scaled by 100 so no division is needed. */
export function checkTolerance(open: string, counted: string): ToleranceCheck {
  const scaledCount = parseDecimal(counted).times(wholeAsPercent);
  const scaledOpen = parseDecimal(open);
  const upperLimit = scaledOpen.times(wholeAsPercent.plus(receiptTolerance.overPercent));
  const lowerLimit = scaledOpen.times(wholeAsPercent.minus(receiptTolerance.underPercent));
  return toleranceCheckOf(
    toleranceResultOf(scaledCount.cmp(upperLimit), scaledCount.cmp(lowerLimit)),
  );
}

export interface ReceiptToleranceInput {
  readonly orderLineOpen: string;
  /** Null when no expected receipt names the order line: its open quantity is the basis then. */
  readonly stillExpected: string | null;
  readonly counted: string;
  readonly keptOpen: string;
}

/**
 * Judges one part of a delivery (ADR-0025, amendment of 25 Dec 2026, R6). Too much is judged against
 * the order line's open quantity. Too little is judged against what the expected receipt still
 * expects, and a quantity kept open counts as if it had arrived. An order line that no expected
 * receipt names has nothing to keep open, so its count is judged alone.
 */
export function checkReceiptTolerance(receipt: ReceiptToleranceInput): ToleranceCheck {
  const againstOrderLine = checkTolerance(receipt.orderLineOpen, receipt.counted);
  if (againstOrderLine.result === 'over' || receipt.stillExpected === null) {
    return againstOrderLine;
  }
  const countedOrKeptOpen = addDecimal(receipt.counted, receipt.keptOpen);
  const againstExpected = checkTolerance(receipt.stillExpected, countedOrKeptOpen);
  return againstExpected.result === 'under' ? againstExpected : toleranceCheckOf('within');
}

/** What a goods receipt says of an order line, over all its lots. */
export interface CountOfLine {
  readonly counted: string;
  readonly keptOpen: string;
  readonly damagedOrWrong: string;
}

/**
 * What one goods receipt loses of what is due: missing, damaged and wrong goods added up. A quantity
 * kept open is not missing. Goods above what is due do not make up for damaged ones.
 */
export function lostOfDue(due: string, count: CountOfLine): string {
  const arrivedOrKeptOpen = addDecimal(count.counted, count.keptOpen);
  const arrivedOfDue = compareDecimal(arrivedOrKeptOpen, due) < 0 ? arrivedOrKeptOpen : due;
  return addDecimal(subtractDecimal(due, arrivedOfDue), count.damagedOrWrong);
}

/**
 * Judges what one goods receipt leaves usable of what is due, so a clerk alone cannot split a loss
 * between missing, damaged and wrong goods (ADR-0025, R6, 30 Dec 2026).
 */
export function checkUsableTolerance(due: string, count: CountOfLine): ToleranceCheck {
  return checkTolerance(due, subtractDecimal(due, lostOfDue(due, count)));
}

/** What will not come of a line of an expected receipt. */
export interface ClosedShortage {
  readonly declared: string;
  /** The shortages closed on the line before this one. */
  readonly alreadyClosed: string;
  readonly closing: string;
}

/** All that is closed on the line: what was closed before, and what is closing now. */
export function closedInAll({ alreadyClosed, closing }: ClosedShortage): string {
  return addDecimal(alreadyClosed, closing);
}

/**
 * Judges a closed shortage: all that is closed on the line against its declared quantity. The confirm
 * of a part and the closing of a rest both add to it, so many small shortages cannot pass one by one
 * without a second person. A part that closes nothing more is within: what was closed before it was
 * judged when it was closed.
 */
export function checkClosedShortageTolerance(shortage: ClosedShortage): ToleranceCheck {
  if (compareDecimal(shortage.closing, '0') === 0) {
    return toleranceCheckOf('within');
  }
  return checkTolerance(
    shortage.declared,
    subtractDecimal(shortage.declared, closedInAll(shortage)),
  );
}

/** What a line of an expected receipt lost: what will not come, and what came damaged or wrong. */
export interface LineLoss extends ClosedShortage {
  /** What the parts before this one recorded as damaged or wrong. */
  readonly alreadyDamagedOrWrong: string;
  readonly damagedOrWrong: string;
}

/** All that is lost of a line, over all its parts, as if it were one closed shortage. */
export function lossAsShortage(loss: LineLoss): ClosedShortage {
  return {
    declared: loss.declared,
    alreadyClosed: addDecimal(loss.alreadyClosed, loss.alreadyDamagedOrWrong),
    closing: addDecimal(loss.closing, loss.damagedOrWrong),
  };
}

/** Judges all that is lost of a line. A part or a closing that loses nothing more is within. */
export function checkLossTolerance(loss: LineLoss): ToleranceCheck {
  return checkClosedShortageTolerance(lossAsShortage(loss));
}
