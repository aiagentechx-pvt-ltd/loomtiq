import { StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

interface StageLook {
  tone: ChipTone;
  /** Null for a stage this screen does not know yet. */
  wordKey: MessageKey | null;
}

const stageLooks = new Map<string, StageLook>([
  ['expected', { tone: 'neutral', wordKey: 'purchasing.stage.expected' }],
  ['unloading', { tone: 'info', wordKey: 'purchasing.stage.unloading' }],
  ['in_review', { tone: 'warning', wordKey: 'purchasing.stage.in_review' }],
  ['part_received', { tone: 'warning', wordKey: 'purchasing.stage.part_received' }],
  ['confirmed', { tone: 'success', wordKey: 'purchasing.stage.confirmed' }],
]);

/** How the chip of a stage looks. A newer server can send a stage that has no look here yet. */
function stageLookOf(stage: string): StageLook {
  return stageLooks.get(stage) ?? { tone: 'neutral', wordKey: null };
}

/**
 * A stage without a look shows its key. A stage in review says how many
 * discrepancies wait, in words.
 */
export function StageChip({
  stage,
  discrepancyCount,
}: {
  stage: string;
  discrepancyCount: number;
}) {
  const t = useMessages();
  const { tone, wordKey } = stageLookOf(stage);
  if (wordKey === null) {
    return <StatusChip tone={tone}>{stage}</StatusChip>;
  }
  const stageWord = t(wordKey);
  if (stage !== 'in_review' || discrepancyCount === 0) {
    return (
      <StatusChip tone={tone} dot>
        {stageWord}
      </StatusChip>
    );
  }
  const discrepancies =
    discrepancyCount === 1
      ? t('purchasing.row.discrepancies.one')
      : t('purchasing.row.discrepancies.many', { count: discrepancyCount });
  return (
    <StatusChip tone={tone} dot>
      {t('purchasing.row.stageWithDiscrepancies', { stage: stageWord, discrepancies })}
    </StatusChip>
  );
}
