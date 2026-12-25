import type { StockAge } from '@loomtiq/contracts';
import { BarList } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ageEmptyKey, percentText } from './stock-health-figures';
import { HealthCard } from './stock-health-card';
import type { HealthPart } from './use-stock-health';

const NO_BAR = '0';

function AgeBars({ bands, packages }: { bands: NonNullable<StockAge['bands']>; packages: number }) {
  const t = useMessages();
  const mostPackages = Math.max(...bands.map((band) => band.packages));
  return (
    <>
      <BarList
        shares="hidden"
        rows={bands.map((band) => ({
          label: band.label,
          value: t('inventory.mis.percent', { figure: percentText(band.packages, packages) ?? '' }),
          // As the mockup draws it: the largest band fills its bar, and the others compare with it.
          percent: percentText(band.packages, mostPackages) ?? NO_BAR,
        }))}
      />
      <p className="lq-section-note">{t('inventory.mis.age.note')}</p>
    </>
  );
}

/** How many of the packages are in each age band of the pack. */
export function StockAgeCard({ part }: { part: HealthPart<StockAge> }) {
  const t = useMessages();
  return (
    <HealthCard
      titleKey="inventory.mis.age.title"
      errorKey="inventory.mis.age.error"
      headerEnd={t('inventory.mis.age.scope')}
      part={part}
      emptyKeyOf={ageEmptyKey}
    >
      {({ bands, packages }) => <AgeBars bands={bands ?? []} packages={packages} />}
    </HealthCard>
  );
}
