import { ChartLegend, EmptyState, SectionCard, type ChartLegendItem } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The table of results per sample unit. No result is recorded yet, so it says so and why. */
export function TestResultsCard() {
  const t = useMessages();
  const legend: ChartLegendItem[] = [
    { label: t('quality.disposition.results.pass'), swatch: { tone: 'teal', fill: 'soft' } },
    { label: t('quality.disposition.results.flagged'), swatch: { tone: 'amber', fill: 'soft' } },
    { label: t('quality.disposition.results.fail'), swatch: { tone: 'rose', fill: 'soft' } },
  ];
  return (
    <SectionCard
      title={t('quality.disposition.results.title')}
      headerEnd={<ChartLegend items={legend} />}
    >
      <EmptyState kind="nothing-yet" titleKey="quality.disposition.results.empty" compact />
      <p className="lq-field-hint">{t('quality.disposition.results.reason')}</p>
    </SectionCard>
  );
}
