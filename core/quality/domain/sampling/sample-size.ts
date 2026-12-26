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

/**
 * Spreads the sample size of a table's row over the lots of a request in proportion to their units,
 * by largest remainder, so that the parts add up to it. Every lot gets at least 1, which can take
 * the total above the size. The size is at most the units of all lots.
 */
export function splitSampleSize(sampleSize: number, lotSizes: readonly number[]): number[] {
  const unitCount = lotSizes.reduce((total, lotSize) => total + lotSize, 0);
  const shares = lotSizes.map((lotSize, lotIndex) => ({
    lotIndex,
    whole: Math.floor((sampleSize * lotSize) / unitCount),
    remainder: (sampleSize * lotSize) % unitCount,
  }));
  const spread = shares.reduce((total, share) => total + share.whole, 0);
  const lotsWithOneMore = new Set(
    [...shares]
      .sort((first, second) => second.remainder - first.remainder)
      .slice(0, sampleSize - spread)
      .map((share) => share.lotIndex),
  );
  return shares.map(({ lotIndex, whole }) =>
    Math.max(1, whole + (lotsWithOneMore.has(lotIndex) ? 1 : 0)),
  );
}
