import { useCallback } from 'react';
import { ErrorState, KpiTile, KpiTiles, LoadingState, useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PurchasingReadApi } from './purchasing-read-api';

export interface InboundSummaryTilesProps {
  api: PurchasingReadApi;
}

/** The mockup's two inbound counts: expected today (with overdue detail) and unloading. */
export function InboundSummaryTiles({ api }: InboundSummaryTilesProps) {
  const t = useMessages();
  const load = useCallback(() => api.inboundSummary(), [api]);
  const summary = useLoaded(load);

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
