import type { WorklistSummary } from '@loomtiq/contracts';
import { durationText, KpiTile, KpiTiles, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const SECONDS_PER_MINUTE = 60;

export interface WorklistTilesProps {
  /** The Awaiting decision count of the board, which follows its filters. Null while unknown. */
  awaitingDecision: number | null;
  /** Null while the summary is still loading. */
  summary: WorklistSummary | null;
  /** The summary read failed. The tiles say so; the board stays. */
  failed: boolean;
}

/** A count as text: null while it is unknown, never a zero standing in for it. */
function countText(count: number | null | undefined): string | null {
  return count === null || count === undefined ? null : String(count);
}

/** The median of the window, or a dash with the reason it is missing. */
function TurnaroundTile({ summary, failed }: Omit<WorklistTilesProps, 'awaitingDecision'>) {
  const t = useMessages();
  const label = t('quality.tile.medianTurnaround');
  if (summary === null) {
    return (
      <KpiTile
        label={label}
        value={textOrDash(null)}
        detail={failed ? t('quality.tile.loadError') : undefined}
      />
    );
  }
  const { medianMinutes, windowDays } = summary.turnaround;
  if (medianMinutes === null) {
    return (
      <KpiTile
        label={label}
        value={textOrDash(null)}
        detail={t('quality.tile.turnaroundMissing', { days: windowDays })}
      />
    );
  }
  return <KpiTile label={label} value={durationText(t, medianMinutes * SECONDS_PER_MINUTE)} />;
}

/** The four figures above the board: Awaiting decision from the board, the others from the branch summary. */
export function WorklistTiles({ awaitingDecision, summary, failed }: WorklistTilesProps) {
  const t = useMessages();
  const failure = failed ? t('quality.tile.loadError') : undefined;
  const oldestOverdue = summary?.oldestOverdue ?? null;
  return (
    <KpiTiles>
      <KpiTile
        label={t('quality.tile.dueToday')}
        value={textOrDash(countText(summary?.dueToday))}
        detail={failure}
      />
      <KpiTile
        label={t('quality.tile.overdue')}
        value={textOrDash(countText(summary?.overdue))}
        detail={
          oldestOverdue === null
            ? failure
            : t('quality.tile.oldestOverdue', { number: oldestOverdue.number })
        }
      />
      <KpiTile
        label={t('quality.tile.awaitingDecision')}
        value={textOrDash(countText(awaitingDecision))}
      />
      <TurnaroundTile summary={summary} failed={failed} />
    </KpiTiles>
  );
}
