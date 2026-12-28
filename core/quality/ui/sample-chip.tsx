import type { InspectionRun, InspectionUnitView, SampleOrigin } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { StatusChip, type StatusChipProps } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const originLook: Record<SampleOrigin, { tone: StatusChipProps['tone']; wordsKey: MessageKey }> = {
  plan: { tone: 'info', wordsKey: 'quality.sample.origin.plan' },
  flag: { tone: 'warning', wordsKey: 'quality.sample.origin.flag' },
  failed_unit: { tone: 'error', wordsKey: 'quality.sample.origin.failedUnit' },
  inspector: { tone: 'neutral', wordsKey: 'quality.sample.origin.inspector' },
};

export interface SampleChipProps {
  run: Pick<InspectionRun, 'sample' | 'standard'>;
  unit: Pick<InspectionUnitView, 'sampleOrigin' | 'removal'>;
}

/** Why a unit is in the sample, or that it is not. Nothing for an inspection without a sample. */
export function SampleChip({ run, unit }: SampleChipProps) {
  const t = useMessages();
  if (run.sample === null || run.sample.skipped) return null;
  if (unit.removal !== null) {
    const { reason } = unit.removal;
    return <StatusChip tone="neutral">{t('quality.sample.takenOut', { reason })}</StatusChip>;
  }
  if (unit.sampleOrigin === null) {
    return <StatusChip tone="neutral">{t('quality.sample.origin.none')}</StatusChip>;
  }
  const { tone, wordsKey } = originLook[unit.sampleOrigin];
  const unitLabel = run.standard.unitLabel.toLowerCase();
  return <StatusChip tone={tone}>{t(wordsKey, { unitLabel })}</StatusChip>;
}
