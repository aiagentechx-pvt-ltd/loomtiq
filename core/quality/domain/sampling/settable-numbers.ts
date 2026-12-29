import { samplingNumbersSchema, type SamplingNumbers, type SamplingPlan } from '@loomtiq/contracts';

type SamplingNumber = keyof SamplingNumbers;

/** A number that does not fit the plan. */
export interface SamplingNumberProblem {
  readonly number: SamplingNumber;
  readonly message: string;
}

const numbersOfMethod: Record<SamplingPlan['method'], readonly SamplingNumber[]> = {
  all: [],
  fixed: ['fixedCount'],
  percentage: ['percentage', 'minimum', 'maximum'],
  acceptance_table: [],
};

const missingFromPlan: Record<SamplingNumber, string> = {
  percentage: 'This plan has no percentage.',
  minimum: 'This plan has no minimum.',
  maximum: 'This plan has no maximum.',
  fixedCount: 'This plan has no fixed count.',
  raisedPercentage: 'This plan has no raised percentage.',
  flaggedUnitsJoin: 'This plan does not say whether flagged units join.',
};

/** The numbers without the keys that are not set. */
function setNumbers(numbers: SamplingNumbers): SamplingNumbers {
  const isSet = ([, value]: [string, unknown]) => value !== undefined;
  return samplingNumbersSchema.parse(Object.fromEntries(Object.entries(numbers).filter(isSet)));
}

function read(plan: SamplingPlan): SamplingNumbers {
  const { percentage, minimum, maximum, fixedCount, flaggedUnitsJoin, onUnitFail } = plan;
  const { raisedPercentage } = onUnitFail;
  return setNumbers({
    percentage,
    minimum,
    maximum,
    fixedCount,
    raisedPercentage,
    flaggedUnitsJoin,
  });
}

function apply(plan: SamplingPlan, numbers: SamplingNumbers): SamplingPlan {
  const { raisedPercentage, ...onPlan } = setNumbers(numbers);
  const onUnitFail =
    raisedPercentage === undefined ? plan.onUnitFail : { ...plan.onUnitFail, raisedPercentage };
  return { ...plan, ...onPlan, onUnitFail };
}

function settableOn({ method, onUnitFail }: SamplingPlan): ReadonlySet<string> {
  return new Set<string>([
    ...numbersOfMethod[method],
    ...(onUnitFail.action === 'raise' ? ['raisedPercentage'] : []),
    'flaggedUnitsJoin',
  ]);
}

/** Names the number the tenant set; when it set both, the maximum. */
function crossedLimits(plan: SamplingPlan, numbers: SamplingNumbers): SamplingNumberProblem[] {
  const { minimum, maximum } = apply(plan, numbers);
  if (minimum === undefined || maximum === undefined || maximum >= minimum) {
    return [];
  }
  return numbers.maximum === undefined
    ? [{ number: 'minimum', message: `The minimum ${minimum} is above the maximum ${maximum}.` }]
    : [{ number: 'maximum', message: `The maximum ${maximum} is below the minimum ${minimum}.` }];
}

function problemsWith(
  plan: SamplingPlan,
  numbers: SamplingNumbers,
): readonly SamplingNumberProblem[] {
  const settable = settableOn(plan);
  const missing = samplingNumbersSchema
    .keyof()
    .options.filter((number) => numbers[number] !== undefined && !settable.has(number))
    .map((number) => ({ number, message: missingFromPlan[number] }));
  return missing.length > 0 ? missing : crossedLimits(plan, numbers);
}

/** The numbers of a plan a tenant may set for itself. The method, the basis and the selection stay the pack's. */
export const settableSamplingNumbers = {
  /** The numbers the plan has, which stand until a tenant sets its own. */
  read,
  /** What is wrong with these numbers in place of the plan's own. Empty when nothing is. */
  problemsWith,
  /** A new plan with these numbers in place. A number left out keeps the plan's own. */
  apply,
};
