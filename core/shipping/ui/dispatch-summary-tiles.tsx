import { KpiTile, KpiTiles } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DispatchRow } from './dispatch-filter';

/** Counts of the dispatches the board has loaded: what waits at the gate and what has left. */
export function DispatchSummaryTiles({ rows }: { rows: readonly DispatchRow[] }) {
  const t = useMessages();
  const waiting = rows.filter((row) => row.status === 'ready');
  const shipped = rows.filter((row) => row.status === 'shipped');
  const unitsWaiting = waiting.reduce((total, row) => total + row.unitCount, 0);
  return (
    <KpiTiles>
      <KpiTile
        label={t('shipping.tile.ready')}
        value={String(waiting.length)}
        detail={t('shipping.tile.note', { count: rows.length })}
      />
      <KpiTile label={t('shipping.tile.units')} value={String(unitsWaiting)} />
      <KpiTile label={t('shipping.tile.shipped')} value={String(shipped.length)} />
    </KpiTiles>
  );
}
