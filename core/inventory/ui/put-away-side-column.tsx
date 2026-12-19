import { EmptyState, SectionCard, TileMap, type ChartLegendItem } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The five states of a rack place, as the mockup draws them. */
function useRackLegend(): ChartLegendItem[] {
  const t = useMessages();
  return [
    { label: t('inventory.putAway.rack.empty'), swatch: { tone: 'neutral', fill: 'soft' } },
    { label: t('inventory.putAway.rack.partlyUsed'), swatch: { tone: 'blue', fill: 'soft' } },
    { label: t('inventory.putAway.rack.full'), swatch: { tone: 'neutral', fill: 'strong' } },
    { label: t('inventory.putAway.rack.chosen'), swatch: { tone: 'teal', fill: 'strong' } },
    { label: t('inventory.putAway.rack.locked'), swatch: { tone: 'amber', fill: 'soft' } },
  ];
}

/**
 * The right card, as the mockup draws it: the rack of the chosen place (no rack data yet, so an
 * empty grid with its legend), the forklift queue (nothing yet) and the handheld flow, which is
 * not built.
 */
export function PutAwaySideColumn() {
  const t = useMessages();
  const legend = useRackLegend();
  return (
    <SectionCard title={t('inventory.putAway.rack.title')}>
      <p className="lq-section-note">{t('inventory.putAway.rack.hint')}</p>
      <TileMap aria-label={t('inventory.putAway.rack.grid')} tiles={[]} legend={legend} />
      <SectionCard variant="inset" title={t('inventory.putAway.forklift.title')}>
        <EmptyState kind="nothing-yet" titleKey="inventory.putAway.forklift.empty" compact />
      </SectionCard>
      <p className="lq-section-note">{t('inventory.putAway.handheld')}</p>
    </SectionCard>
  );
}
