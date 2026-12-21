import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface WorklistTilesProps {
  /** The Awaiting decision count as text, or null while the board does not know it. */
  awaitingDecision: string | null;
}

/** The four figures above the board. Only Awaiting decision has a source; the others say why they have none. */
export function WorklistTiles({ awaitingDecision }: WorklistTilesProps) {
  const t = useMessages();
  return (
    <KpiTiles>
      <KpiTile
        label={t('quality.tile.dueToday')}
        value={textOrDash(null)}
        detail={t('quality.tile.dueCountsReason')}
      />
      <KpiTile
        label={t('quality.tile.overdue')}
        value={textOrDash(null)}
        detail={t('quality.tile.dueCountsReason')}
      />
      <KpiTile label={t('quality.tile.awaitingDecision')} value={textOrDash(awaitingDecision)} />
      <KpiTile
        label={t('quality.tile.medianTurnaround')}
        value={textOrDash(null)}
        detail={t('quality.tile.turnaroundReason')}
      />
    </KpiTiles>
  );
}
