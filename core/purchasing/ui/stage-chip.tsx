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

/** A stage the catalogue has no word for shows its key. */
export function StageChip({ stage }: { stage: string }) {
  const t = useMessages();
  const known = stageWords.get(stage);
  return known ? (
    <StatusChip tone={known.tone} dot>
      {t(known.wordKey)}
    </StatusChip>
  ) : (
    <StatusChip tone="neutral">{stage}</StatusChip>
  );
}
