import type { PlaceRuleView } from '@loomtiq/contracts';
import { Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export const allZonesFilter = '' as const;
/** A zone key is a code of letters, digits and underscores, so this can never be one. */
const noZoneFilter = '*none' as const;

export function rulesInZone(
  rows: readonly PlaceRuleView[],
  zoneFilter: string,
): readonly PlaceRuleView[] {
  if (zoneFilter === allZonesFilter) {
    return rows;
  }
  const zoneKey = zoneFilter === noZoneFilter ? null : zoneFilter;
  return rows.filter((row) => row.zoneKey === zoneKey);
}

export function PlaceRulesToolbar({
  zones,
  zoneFilter,
  onZoneFilterChange,
}: {
  zones: readonly SelectOption<string>[];
  zoneFilter: string;
  onZoneFilterChange: (zoneFilter: string) => void;
}) {
  const t = useMessages();
  const options: SelectOption<string>[] = [
    { value: allZonesFilter, label: t('inventory.placeRules.zone.all') },
    { value: noZoneFilter, label: t('inventory.placeRules.zone.none') },
    ...zones,
  ];
  return (
    <Select
      aria-label={t('inventory.placeRules.zoneFilter')}
      variant="filled"
      value={zoneFilter}
      options={options}
      onChange={onZoneFilterChange}
    />
  );
}
