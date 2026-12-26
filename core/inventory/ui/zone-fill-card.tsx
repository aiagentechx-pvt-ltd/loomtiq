import type { ZoneFill } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { BarList, type BarListRow } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  placesNotCounted,
  placesNotCountedText,
  zoneEmptyKey,
  type ZoneRow,
} from './stock-health-figures';
import { HealthCard } from './stock-health-card';
import type { HealthPart } from './use-stock-health';

type Messages = ReturnType<typeof useMessages>;

const NO_BAR = '0';
const FULL_BAR = '100';

/** A zone fuller than its capacity has a full bar; the text beside it says how full it is. */
function barLength(sharePercent: string): string {
  return parseDecimal(sharePercent).greaterThan(FULL_BAR) ? FULL_BAR : sharePercent;
}

function barRow(t: Messages, { zone, sharePercent }: ZoneRow): BarListRow {
  const label = zone?.label ?? t('inventory.mis.zone.none');
  return sharePercent === null
    ? { label, value: t('inventory.mis.zone.noCapacity'), percent: NO_BAR }
    : {
        label,
        value: t('inventory.mis.percent', { figure: sharePercent }),
        percent: barLength(sharePercent),
      };
}

function PlacesNotCounted({ count }: { count: number }) {
  const t = useMessages();
  if (count === 0) {
    return null;
  }
  return <p className="lq-section-note">{placesNotCountedText(t, count)}</p>;
}

/** How full the storage places of each zone are, against the capacity set for them. */
export function ZoneFillCard({ part }: { part: HealthPart<ZoneFill> }) {
  const t = useMessages();
  return (
    <HealthCard
      titleKey="inventory.mis.zone.title"
      errorKey="inventory.mis.zone.error"
      headerEnd={t('inventory.mis.zone.scope')}
      part={part}
      emptyKeyOf={zoneEmptyKey}
    >
      {(fill) => (
        <>
          <BarList shares="hidden" rows={fill.zones.map((row) => barRow(t, row))} />
          <PlacesNotCounted count={placesNotCounted(fill)} />
        </>
      )}
    </HealthCard>
  );
}
