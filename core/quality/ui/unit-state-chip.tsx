import type { InspectionUnitView } from '@loomtiq/contracts';
import { StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface UnitStateChipProps {
  state: InspectionUnitView['state'];
}

/** Whether a unit still takes readings, as a word and a shape. */
export function UnitStateChip({ state }: UnitStateChipProps) {
  const t = useMessages();
  return state === 'finished' ? (
    <StatusChip tone="success" shape="circle">
      {t('inspection.capture.state.finished')}
    </StatusChip>
  ) : (
    <StatusChip tone="neutral" shape="dashed">
      {t('inspection.capture.state.open')}
    </StatusChip>
  );
}
