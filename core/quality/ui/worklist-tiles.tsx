import type { WorklistSummary } from '@loomtiq/contracts';
import { KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { oldestOverdueName, turnaroundFigure } from './worklist-tile-figures';

export interface WorklistTilesProps {
  /** Null while the summary is still loading. */
  summary: WorklistSummary | null;
  /** The summary read failed. The tiles say so; the board stays. */
  failed: boolean;
}

function countText(value: number | undefined): string | null {
  return value === undefined ? null : String(value);
}

/** The four figures above the board, from the branch summary. */
export function WorklistTiles({ summary, failed }: WorklistTilesProps) {
  const t = useMessages();
  const missing = failed ? t('quality.tile.loadError') : undefined;
  const overdueName = summary === null ? null : oldestOverdueName(summary);
  const median = summary?.turnaround.medianMinutes ?? null;
  const turnaroundMissing =
    summary !== null && median === null
      ? t('quality.tile.turnaroundMissing', { days: String(summary.turnaround.windowDays) })
      : missing;
  return (
    <KpiTiles>
      <KpiTile
        label={t('quality.tile.dueToday')}
        value={textOrDash(countText(summary?.dueToday))}
        detail={missing}
      />
      <KpiTile
        label={t('quality.tile.overdue')}
        value={textOrDash(countText(summary?.overdue))}
        detail={
          overdueName === null ? missing : t('quality.tile.oldestOverdue', { number: overdueName })
        }
      />
      <KpiTile
        label={t('quality.tile.awaitingDecision')}
        value={textOrDash(countText(summary?.awaitingDecision))}
        detail={missing}
      />
      <KpiTile
        label={t('quality.tile.medianTurnaround')}
        value={textOrDash(turnaroundFigure(median))}
        detail={turnaroundMissing}
      />
    </KpiTiles>
  );
}
