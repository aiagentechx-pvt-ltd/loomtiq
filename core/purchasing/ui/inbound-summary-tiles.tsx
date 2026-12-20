import { ErrorState, KpiTile, KpiTiles, LoadingState } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InboundSummaryState } from './use-inbound-summary';

export interface InboundSummaryTilesProps {
  summary: InboundSummaryState;
}

/** The mockup's two inbound counts: expected today (with overdue detail) and unloading. */
export function InboundSummaryTiles({ summary }: InboundSummaryTilesProps) {
  const t = useMessages();

  if (summary.kind === 'loading') {
    return <LoadingState />;
  }
  if (summary.kind === 'failed') {
    return <ErrorState titleKey="purchasing.summary.error" />;
  }
  return (
    <KpiTiles>
      <KpiTile
        label={t('purchasing.summary.expectedToday')}
        value={String(summary.value.expectedToday)}
        detail={t('purchasing.summary.overdue', { count: summary.value.overdue })}
      />
      <KpiTile label={t('purchasing.stage.unloading')} value={String(summary.value.unloading)} />
    </KpiTiles>
  );
}
