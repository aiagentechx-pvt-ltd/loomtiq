import type { InspectionRun, InspectionSample, SamplingPlan } from '@loomtiq/contracts';
import type { useMessages } from '@loomtiq/ui/shell';

type Translate = ReturnType<typeof useMessages>;

const SEPARATOR = ' · ';

/** The units asked for, with the ones that joined on top; for a plan on pieces, the pieces asked for. */
function sampleSize({ basis, targetSize, unitsInSample }: InspectionSample): number {
  return basis === 'pieces' ? targetSize : Math.max(targetSize, unitsInSample);
}

function planWords(
  { method, percentage = '', minimum = 0, maximum, fixedCount = 0 }: SamplingPlan,
  t: Translate,
): string {
  switch (method) {
    case 'all':
      return t('quality.sample.plan.all');
    case 'fixed':
      return t('quality.sample.plan.fixed', { fixedCount });
    case 'acceptance_table':
      return t('quality.sample.plan.table');
    case 'percentage':
      return maximum === undefined
        ? t('quality.sample.plan.percentage', { percentage, minimum })
        : t('quality.sample.plan.percentageToMaximum', { percentage, minimum, maximum });
  }
}

function raisedWords({ onUnitFail }: SamplingPlan, unitLabel: string, t: Translate): string {
  return onUnitFail.raisedPercentage === undefined
    ? t('quality.sample.raised.all', { unitLabel })
    : t('quality.sample.raised.percentage', { percentage: onUnitFail.raisedPercentage, unitLabel });
}

/** The size of the sample, the plan it comes from, and whether a failed unit made it larger, in one line. */
export function sampleSummaryLine(
  sample: InspectionSample,
  standard: { unitLabel: string },
  t: Translate,
): string {
  const { basis, lotSize, plan, raised, skipped } = sample;
  if (skipped) {
    return t('quality.sample.skipped');
  }
  const unitLabel = standard.unitLabel.toLowerCase();
  const size = t(`quality.sample.size.${basis}`, { size: sampleSize(sample), lotSize });
  const parts = [size, planWords(plan, t)];
  return (raised ? [...parts, raisedWords(plan, unitLabel, t)] : parts).join(SEPARATOR);
}

/** What a further round was asked for; null for the first round. */
export function roundLine(
  { round, furtherUnits }: Pick<InspectionRun, 'round' | 'furtherUnits'>,
  t: Translate,
): string | null {
  if (furtherUnits === null) return null;
  return furtherUnits === 1
    ? t('quality.sample.round.one', { round })
    : t('quality.sample.round', { round, count: furtherUnits });
}

/** How far the sample has got: units finished, or pieces checked for a plan on pieces. */
export function sampleProgressLine(sample: InspectionSample, t: Translate): string {
  const size = sampleSize(sample);
  return sample.basis === 'pieces'
    ? t('quality.sample.progress.pieces', { checked: sample.piecesChecked, size })
    : t('quality.sample.progress.units', { finished: sample.unitsFinished, size });
}
