import { ChartLegend, EmptyState, SectionCard, type ChartLegendItem } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The dock schedule has no booking data yet, so the card shows its legend and says so. */
export function DockScheduleCard() {
  const t = useMessages();
  const legend: readonly ChartLegendItem[] = [
    { label: t('purchasing.dock.unloading'), swatch: { tone: 'blue', fill: 'strong' } },
    { label: t('purchasing.dock.booked'), swatch: { tone: 'blue', fill: 'soft' } },
    { label: t('purchasing.dock.late'), swatch: { tone: 'amber', fill: 'strong' } },
  ];
  return (
    <SectionCard title={t('purchasing.dock.heading')} headerEnd={<ChartLegend items={legend} />}>
      <EmptyState kind="nothing-yet" titleKey="purchasing.dock.notSetUp" compact />
    </SectionCard>
  );
}
