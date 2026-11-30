import type { WorklistRow } from '@loomtiq/contracts';
import { StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** Every flag is a word, never only a colour. */
export function RequestChips({ row }: { row: WorklistRow }) {
  const t = useMessages();
  return (
    <>
      {row.priority === 'urgent' ? (
        <StatusChip tone="error">{t('quality.priority.urgent')}</StatusChip>
      ) : null}
      {row.isOverdue ? <StatusChip tone="error">{t('quality.chip.overdue')}</StatusChip> : null}
      {row.concessionAsked ? (
        <StatusChip tone="info">{t('quality.chip.concessionAsked')}</StatusChip>
      ) : null}
      {row.state === 'needs_standard' ? (
        <StatusChip tone="warning">{t('quality.chip.noStandard')}</StatusChip>
      ) : null}
    </>
  );
}
