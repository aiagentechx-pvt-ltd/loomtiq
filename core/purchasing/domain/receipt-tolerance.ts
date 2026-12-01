import type { toleranceResults } from '@loomtiq/contracts';
import { ExactDecimal, parseDecimal } from '@loomtiq/decimal';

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
  const result = toleranceResultOf(scaledCount.cmp(upperLimit), scaledCount.cmp(lowerLimit));
  return {
    result,
    overPercent: receiptTolerance.overPercent,
    underPercent: receiptTolerance.underPercent,
    needsApproval: result !== 'within' && receiptTolerance.approvalBeyond,
  };
}
