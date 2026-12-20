import { inboundStages, type InboundBoardRow } from '@loomtiq/contracts';
import { StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

const stageTones = {
  expected: 'neutral',
  unloading: 'info',
  in_review: 'warning',
  confirmed: 'success',
} as const satisfies Record<InboundBoardRow['stage'], ChipTone>;

const stageWords = new Map<string, { tone: ChipTone; wordKey: MessageKey }>(
  inboundStages.map((stage) => [
    stage,
    { tone: stageTones[stage], wordKey: `purchasing.stage.${stage}` },
  ]),
);

/**
 * A stage the catalogue has no word for shows its key. A stage in review says how many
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
  const known = stageWords.get(stage);
  if (known === undefined) {
    return <StatusChip tone="neutral">{stage}</StatusChip>;
  }
  const stageWord = t(known.wordKey);
  if (stage !== 'in_review' || discrepancyCount === 0) {
    return (
      <StatusChip tone={known.tone} dot>
        {stageWord}
      </StatusChip>
    );
  }
  const discrepancies =
    discrepancyCount === 1
      ? t('purchasing.row.discrepancies.one')
      : t('purchasing.row.discrepancies.many', { count: discrepancyCount });
  return (
    <StatusChip tone={known.tone} dot>
      {t('purchasing.row.stageWithDiscrepancies', { stage: stageWord, discrepancies })}
    </StatusChip>
  );
}
