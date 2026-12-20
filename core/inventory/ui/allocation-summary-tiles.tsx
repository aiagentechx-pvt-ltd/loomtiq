import { useCallback } from 'react';
import { ErrorState, KpiTile, KpiTiles, LoadingState, useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { AllocationBoardQuery } from '@loomtiq/contracts';
import type { MaterialRequestApi } from './material-request-api';

const neededLabelKeys = {
  next_7_days: 'inventory.allocation.tile.needed.next7Days',
  next_14_days: 'inventory.allocation.tile.needed.next14Days',
  all: 'inventory.allocation.tile.needed.all',
} as const satisfies Record<AllocationBoardQuery['window'], string>;

export interface AllocationSummaryTilesProps {
  api: MaterialRequestApi;
  window: AllocationBoardQuery['window'];
}

/** The mockup's four counts of request lines. Quantities of different items are never summed. */
export function AllocationSummaryTiles({ api, window }: AllocationSummaryTilesProps) {
  const t = useMessages();
  const load = useCallback(() => api.boardSummary(window), [api, window]);
  const summary = useLoaded(load);

  if (summary.kind === 'loading') {
    return <LoadingState />;
  }
  if (summary.kind === 'failed') {
    return <ErrorState titleKey="inventory.allocation.summary.error" />;
  }
  return (
    <KpiTiles>
      <KpiTile label={t(neededLabelKeys[window])} value={String(summary.value.linesInWindow)} />
      <KpiTile
        label={t('inventory.allocation.tile.covered')}
        value={String(summary.value.fullyCovered)}
        detail={t('inventory.allocation.tile.coveredDetail')}
        detailTone="positive"
      />
      <KpiTile
        label={t('inventory.allocation.tile.afterInspection')}
        value={String(summary.value.coveredAfterInspection)}
        detail={t('inventory.allocation.tile.afterInspectionDetail')}
        detailTone="negative"
      />
      <KpiTile
        label={t('inventory.allocation.tile.short')}
        value={String(summary.value.short)}
        valueTone="negative"
        detail={t('inventory.allocation.tile.shortDetail')}
        detailTone="negative"
      />
    </KpiTiles>
  );
}
