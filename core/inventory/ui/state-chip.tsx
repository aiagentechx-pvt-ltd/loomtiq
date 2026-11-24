import type { StockStateLabel } from '@loomtiq/contracts';
import { StatusChip } from '@loomtiq/ui/form';

export type StateLabels = ReadonlyMap<string, StockStateLabel>;

/** A state with no label from the pack shows its key, with no dot. */
export function StateChip({ stateKey, labels }: { stateKey: string; labels: StateLabels }) {
  const label = labels.get(stateKey);
  if (!label) {
    return <StatusChip tone="neutral">{stateKey}</StatusChip>;
  }
  return (
    <StatusChip tone="neutral" dot={label.tone}>
      {label.label}
    </StatusChip>
  );
}
