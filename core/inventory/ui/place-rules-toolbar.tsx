import type { PlaceRuleView } from '@loomtiq/contracts';
import { Select, Stack, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PlaceReads, PlaceRuleDraft } from './place-rule-draft';
import { PlaceRulePicker } from './place-rule-picker';

export const allZonesFilter = '' as const;
/** A zone key is a code of letters, digits and underscores, so this can never be one. */
export const noZoneFilter = '*none' as const;

/** The rules of one zone. Handle `noZoneFilter` before calling this: no rule matches it, as most places with no zone have no rule. */
export function rulesInZone(
  rows: readonly PlaceRuleView[],
  zoneFilter: string,
): readonly PlaceRuleView[] {
  if (zoneFilter === allZonesFilter) {
    return rows;
  }
  return rows.filter((row) => row.zoneKey === zoneFilter);
}

export function PlaceRulesToolbar({
  zones,
  zoneFilter,
  onZoneFilterChange,
  placeReads,
  rules,
  onEdit,
}: {
  zones: readonly SelectOption<string>[];
  zoneFilter: string;
  onZoneFilterChange: (zoneFilter: string) => void;
  /** Absent when the person may not give a place its rule. */
  placeReads: PlaceReads | undefined;
  /** Null until the rules are read: only then is it known whether a place has one. */
  rules: readonly PlaceRuleView[] | null;
  onEdit: (rule: PlaceRuleDraft) => void;
}) {
  const t = useMessages();
  const options: SelectOption<string>[] = [
    { value: allZonesFilter, label: t('inventory.placeRules.zone.all') },
    { value: noZoneFilter, label: t('inventory.placeRules.zone.none') },
    ...zones,
  ];
  return (
    <Stack gap="small">
      <Select
        aria-label={t('inventory.placeRules.zoneFilter')}
        variant="filled"
        value={zoneFilter}
        options={options}
        onChange={onZoneFilterChange}
      />
      {placeReads === undefined || rules === null ? null : (
        <PlaceRulePicker reads={placeReads} rules={rules} onEdit={onEdit} />
      )}
    </Stack>
  );
}
