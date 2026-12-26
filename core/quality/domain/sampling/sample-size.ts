import type { SamplingPlan } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';

const WHOLE_LOT_PERCENTAGE = '100';

type SizeLimits = Pick<SamplingPlan, 'minimum' | 'maximum'>;

/** At least the plan's minimum, at most its maximum, and never above the lot. */
function withinLimits(size: number, { minimum, maximum }: SizeLimits, lotSize: number): number {
  const raised = Math.max(size, minimum ?? 0);
  return Math.min(raised, maximum ?? lotSize, lotSize);
}

/** A percentage of the lot in exact decimals, rounded up to whole units. */
function percentageOf(lotSize: number, percentage: string): number {
  return parseDecimal(percentage).times(lotSize).dividedBy(WHOLE_LOT_PERCENTAGE).ceil().toNumber();
}

/** The plan needs a number it does not have, which its own schema refuses. */
function neededBy(plan: SamplingPlan, field: string): Error {
  return new Error(`A sampling plan with the method ${plan.method} has no ${field}.`);
}

/**
 * How many units, or pieces, a plan takes from a lot of this size. `tableSampleSize` is the size
 * the table's row gives, for a plan with the method acceptance_table.
 */
export function planSampleSize(
  plan: SamplingPlan,
  lotSize: number,
  tableSampleSize?: number,
): number {
  switch (plan.method) {
    case 'all':
      return lotSize;
    case 'fixed':
      if (plan.fixedCount === undefined) {
        throw neededBy(plan, 'fixedCount');
      }
      return Math.min(plan.fixedCount, lotSize);
    case 'percentage':
      if (plan.percentage === undefined) {
        throw neededBy(plan, 'percentage');
      }
      return withinLimits(percentageOf(lotSize, plan.percentage), plan, lotSize);
    case 'acceptance_table':
      if (tableSampleSize === undefined) {
        throw neededBy(plan, 'table row');
      }
      return Math.min(tableSampleSize, lotSize);
  }
}

/** How large the sample of a lot is after a failed unit. It never gets smaller. */
export function raisedSampleSize(plan: SamplingPlan, lotSize: number, currentSize: number): number {
  const { action, raisedPercentage } = plan.onUnitFail;
  switch (action) {
    case 'none':
      return currentSize;
    case 'all':
      return lotSize;
    case 'raise':
      if (raisedPercentage === undefined) {
        throw neededBy(plan, 'raisedPercentage');
      }
      return Math.max(
        currentSize,
        withinLimits(percentageOf(lotSize, raisedPercentage), plan, lotSize),
      );
  }
}
