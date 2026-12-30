import type { InspectionStandard, SamplingNumbers, SamplingPlan } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';

// A screen may not import the server's domain. These mirror `domain/sampling`, so that the preview counts
// as a start does. Change both together: `sampling-preview.spec.ts` compares the two.

const WHOLE_LOT_PERCENTAGE = '100';

/** The numbers a tenant may set, in the order the screen shows them. */
export const samplingNumberKeys = [
  'percentage',
  'minimum',
  'maximum',
  'fixedCount',
  'raisedPercentage',
  'flaggedUnitsJoin',
] as const satisfies readonly (keyof SamplingNumbers)[];
export type SamplingNumberKey = (typeof samplingNumberKeys)[number];

const numbersOfMethod: Record<SamplingPlan['method'], readonly SamplingNumberKey[]> = {
  all: [],
  fixed: ['fixedCount'],
  percentage: ['percentage', 'minimum', 'maximum'],
  acceptance_table: [],
};

/** The numbers this plan lets a tenant set. The server refuses any other. */
export function settableNumberKeys({ method, onUnitFail }: SamplingPlan): SamplingNumberKey[] {
  return samplingNumberKeys.filter(
    (key) =>
      key === 'flaggedUnitsJoin' ||
      numbersOfMethod[method].includes(key) ||
      (key === 'raisedPercentage' && onUnitFail.action === 'raise'),
  );
}

/** The plan with the tenant's numbers in place. A number left out keeps the plan's own. */
export function planInForce(
  plan: SamplingPlan,
  { raisedPercentage = plan.onUnitFail.raisedPercentage, ...own }: SamplingNumbers,
): SamplingPlan {
  return {
    ...plan,
    percentage: own.percentage ?? plan.percentage,
    minimum: own.minimum ?? plan.minimum,
    maximum: own.maximum ?? plan.maximum,
    fixedCount: own.fixedCount ?? plan.fixedCount,
    flaggedUnitsJoin: own.flaggedUnitsJoin ?? plan.flaggedUnitsJoin,
    onUnitFail: { ...plan.onUnitFail, raisedPercentage },
  };
}

/**
 * Whether a start takes these numbers. Numbers a tenant set earlier may not fit a newer version of
 * the pack's plan, and a start is then refused until they are changed.
 */
export function numbersFitPlan(plan: SamplingPlan, own: SamplingNumbers): boolean {
  const settable = settableNumberKeys(plan);
  const { minimum = 0, maximum = minimum } = planInForce(plan, own);
  return (
    samplingNumberKeys.every((key) => own[key] === undefined || settable.includes(key)) &&
    maximum >= minimum
  );
}

/** This percentage of the lot, rounded up, within the plan's minimum and maximum and the lot. */
function sizeByPercentage(
  percentage: string,
  { minimum = 0, maximum }: SamplingPlan,
  lotSize: number,
): number {
  const share = parseDecimal(percentage).times(lotSize).dividedBy(WHOLE_LOT_PERCENTAGE).ceil();
  return Math.min(Math.max(share.toNumber(), minimum), maximum ?? lotSize, lotSize);
}

type StandardWithTable = Pick<InspectionStandard, 'samplingTable'>;

/** The sample size of the table's row for this lot size; undefined when no row covers it. */
function tableSize({ samplingTable }: StandardWithTable, lotSize: number): number | undefined {
  return samplingTable?.bands.find(
    ({ lotSizeFrom, lotSizeTo }) => lotSizeFrom <= lotSize && lotSize <= (lotSizeTo ?? lotSize),
  )?.sampleSize;
}

function firstSize(
  plan: SamplingPlan,
  standard: StandardWithTable,
  lotSize: number,
): number | undefined {
  const { method, percentage, fixedCount } = plan;
  if (method === 'all') return lotSize;
  if (method === 'percentage') {
    return percentage === undefined ? undefined : sizeByPercentage(percentage, plan, lotSize);
  }
  const count = method === 'fixed' ? fixedCount : tableSize(standard, lotSize);
  return count === undefined ? undefined : Math.min(count, lotSize);
}

function sizeAfterFailure(plan: SamplingPlan, lotSize: number, size: number): number {
  const { action, raisedPercentage } = plan.onUnitFail;
  if (action === 'all') return lotSize;
  return raisedPercentage === undefined
    ? size
    : Math.max(size, sizeByPercentage(raisedPercentage, plan, lotSize));
}

/** How many units, or pieces, a lot of one size gives. */
export interface SamplePreview {
  size: number;
  /** After a failed unit. */
  sizeAfterFailure: number;
}

/** What the plan samples from a lot of this size; null when the standard's table has no row for it. */
export function previewSample(
  plan: SamplingPlan,
  standard: StandardWithTable,
  lotSize: number,
): SamplePreview | null {
  const size = firstSize(plan, standard, lotSize);
  return size === undefined
    ? null
    : { size, sizeAfterFailure: sizeAfterFailure(plan, lotSize, size) };
}
