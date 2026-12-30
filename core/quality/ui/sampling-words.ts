import type {
  InspectionStandard,
  SamplingNumbers,
  SamplingPlan,
  SamplingTable,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import type { SamplePreview } from './sampling-preview';

type Translate = ReturnType<typeof useMessages>;
type SampledStandard = Pick<InspectionStandard, 'sampling' | 'samplingTable' | 'minimumUnits'>;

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

/** The numbers the plan itself has. */
export function numbersOfPlan(plan: SamplingPlan): SamplingNumbers {
  const { percentage, minimum, maximum, fixedCount, flaggedUnitsJoin, onUnitFail } = plan;
  const { raisedPercentage } = onUnitFail;
  return { percentage, minimum, maximum, fixedCount, raisedPercentage, flaggedUnitsJoin };
}

const percentText = (percentage = '0') => plainString(parseDecimal(percentage));

/** A number of the plan in words; null when it is not set. */
export function samplingNumberText(
  numbers: SamplingNumbers,
  key: SamplingNumberKey,
  t: Translate,
): string | null {
  const entry = numbers[key];
  if (entry === undefined) return null;
  if (typeof entry === 'boolean') {
    return t(entry ? 'quality.standards.sampling.on' : 'quality.standards.sampling.off');
  }
  return typeof entry === 'string' ? percentText(entry) : String(entry);
}

/** The numbers that are set, by name, in one line. */
export function numbersText(numbers: SamplingNumbers, t: Translate): string {
  const named = samplingNumberKeys.flatMap((key) => {
    const number = samplingNumberText(numbers, key, t);
    return number === null ? [] : [`${t(`quality.standards.sampling.number.${key}`)}: ${number}`];
  });
  return `${named.join(', ')}.`;
}

function countText(count: number, { basis }: SamplingPlan, t: Translate): string {
  const key = `quality.standards.sampling.count.${basis}` as const;
  return count === 1 ? t(`${key}.one`) : t(key, { count });
}

/** How many units the plan takes, in words. */
export function samplingRuleText(
  { sampling: plan, samplingTable, minimumUnits }: SampledStandard,
  t: Translate,
): string {
  if (plan === null) return t('quality.standards.sampling.none', { count: minimumUnits });
  const { method, basis, percentage, minimum = 0, maximum, fixedCount = 0 } = plan;
  switch (method) {
    case 'all':
      return t(`quality.standards.sampling.all.${basis}`);
    case 'fixed':
      return t('quality.standards.sampling.fixed', { sample: countText(fixedCount, plan, t) });
    case 'acceptance_table':
      return t('quality.standards.sampling.table', { table: samplingTable?.label ?? '' });
    case 'percentage': {
      const limits = { percentage: percentText(percentage), minimum };
      return maximum === undefined
        ? t(`quality.standards.sampling.percentage.${basis}`, limits)
        : t(`quality.standards.sampling.percentageToMaximum.${basis}`, { ...limits, maximum });
    }
  }
}

const selectionWords = {
  systematic: 'quality.standards.sampling.selection.systematic',
  random: 'quality.standards.sampling.selection.random',
  manual: 'quality.standards.sampling.selection.manual',
} as const satisfies Record<SamplingPlan['selection'], MessageKey>;

export function selectionText({ selection }: SamplingPlan, t: Translate): string {
  return t(selectionWords[selection]);
}

/** What a failed unit does to the sample. */
export function onUnitFailText({ onUnitFail }: SamplingPlan, t: Translate): string {
  const { action, raisedPercentage } = onUnitFail;
  return action === 'raise'
    ? t('quality.standards.sampling.ifFails.raise', { percentage: percentText(raisedPercentage) })
    : t(`quality.standards.sampling.ifFails.${action}`);
}

/** What a lot gives, in counts: which units depends on the request. */
export function previewText(
  preview: SamplePreview | null,
  plan: SamplingPlan,
  t: Translate,
): string {
  if (preview === null) return t('quality.standards.sampling.preview.noBand');
  const { size, sizeAfterFailure } = preview;
  const first = t('quality.standards.sampling.preview.inspect', {
    sample: countText(size, plan, t),
  });
  if (plan.onUnitFail.action === 'none') return first;
  const sample = countText(sizeAfterFailure, plan, t);
  return `${first} ${t('quality.standards.sampling.preview.ifFails', { sample })}`;
}

type Band = SamplingTable['bands'][number];

export function lotSizeText({ lotSizeFrom, lotSizeTo }: Band, t: Translate): string {
  return lotSizeTo === null
    ? t('quality.standards.sampling.band.from', { from: lotSizeFrom })
    : t('quality.standards.sampling.band.range', { from: lotSizeFrom, to: lotSizeTo });
}
