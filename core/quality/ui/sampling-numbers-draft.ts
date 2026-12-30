import {
  samplingNumbersSchema,
  type SamplingNumbers,
  type SamplingPlan,
  type TenantSamplingNumbers,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import { planInForce, settableNumberKeys, type SamplingNumberKey } from './sampling-preview';

export type TypedNumberKey = Exclude<SamplingNumberKey, 'flaggedUnitsJoin'>;

/** What the person typed for each number, and the switch. Empty stands for the pack's value. */
export type SamplingNumbersDraft = Readonly<Record<TypedNumberKey, string>> & {
  readonly flaggedUnitsJoin: boolean;
};
export type NumberProblems = Partial<Record<TypedNumberKey, MessageKey>>;

/** At most nine digits: a larger count is a typing mistake, and stays exact as a JavaScript integer. */
const WHOLE_NUMBER = /^[1-9][0-9]{0,8}$/;

const asCount = (text: string) => (WHOLE_NUMBER.test(text) ? Number(text) : undefined);
const asPercentage = (text: string) =>
  samplingNumbersSchema.shape.percentage.safeParse(text).success ? text : undefined;

export function draftOf(
  plan: SamplingPlan,
  current: TenantSamplingNumbers | null,
): SamplingNumbersDraft {
  const own = current?.numbers ?? {};
  return {
    percentage: own.percentage ?? '',
    minimum: String(own.minimum ?? ''),
    maximum: String(own.maximum ?? ''),
    fixedCount: String(own.fixedCount ?? ''),
    raisedPercentage: own.raisedPercentage ?? '',
    flaggedUnitsJoin: own.flaggedUnitsJoin ?? plan.flaggedUnitsJoin,
  };
}

/**
 * The numbers to send. An empty field, and a switch that stands as the pack has it, are left out.
 * So is a number set earlier that the plan no longer has: the form does not show it.
 */
export function numbersToSend(draft: SamplingNumbersDraft, plan: SamplingPlan): SamplingNumbers {
  const numbers: SamplingNumbers = {
    percentage: asPercentage(draft.percentage.trim()),
    minimum: asCount(draft.minimum.trim()),
    maximum: asCount(draft.maximum.trim()),
    fixedCount: asCount(draft.fixedCount.trim()),
    raisedPercentage: asPercentage(draft.raisedPercentage.trim()),
    flaggedUnitsJoin:
      draft.flaggedUnitsJoin === plan.flaggedUnitsJoin ? undefined : draft.flaggedUnitsJoin,
  };
  return Object.fromEntries(
    settableNumberKeys(plan)
      .filter((key) => numbers[key] !== undefined)
      .map((key) => [key, numbers[key]]),
  );
}

const wrongEntry: Record<TypedNumberKey, MessageKey> = {
  percentage: 'quality.standards.sampling.edit.error.percentage',
  minimum: 'quality.standards.sampling.edit.error.count',
  maximum: 'quality.standards.sampling.edit.error.count',
  fixedCount: 'quality.standards.sampling.edit.error.count',
  raisedPercentage: 'quality.standards.sampling.edit.error.percentage',
};

export const isTypedNumber = (key: SamplingNumberKey): key is TypedNumberKey =>
  key !== 'flaggedUnitsJoin';

/** What to correct before sending. The server checks the same. */
export function problemsOf(draft: SamplingNumbersDraft, plan: SamplingPlan): NumberProblems {
  const numbers = numbersToSend(draft, plan);
  const unreadable = settableNumberKeys(plan)
    .filter(isTypedNumber)
    .filter((key) => draft[key].trim() !== '' && numbers[key] === undefined);
  if (unreadable.length > 0) {
    return Object.fromEntries(unreadable.map((key) => [key, wrongEntry[key]]));
  }
  const { minimum = 0, maximum = minimum } = planInForce(plan, numbers);
  if (maximum >= minimum) return {};
  return numbers.maximum === undefined
    ? { minimum: 'quality.standards.sampling.edit.error.aboveMaximum' }
    : { maximum: 'quality.standards.sampling.edit.error.belowMinimum' };
}
