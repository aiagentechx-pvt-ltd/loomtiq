import type { PlaceRuleView } from '@loomtiq/contracts';
import { Button, StatusChip, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { isOverCapacity } from './place-rule-use';

type Messages = ReturnType<typeof useMessages>;

function zoneWords(zoneKey: string | null, zones: readonly SelectOption<string>[], t: Messages) {
  if (zoneKey === null) {
    return t('inventory.placeRules.zone.none');
  }
  return zones.find((zone) => zone.value === zoneKey)?.label ?? zoneKey;
}

function capacityWords(capacityUnits: number | null, t: Messages) {
  return capacityUnits === null
    ? t('inventory.placeRules.capacity.none')
    : t('inventory.placeRules.capacity.units', { capacity: capacityUnits });
}

function UseCell({ rule, used }: { rule: PlaceRuleView; used: number | undefined }) {
  const t = useMessages();
  if (used === undefined) {
    return <>{t('inventory.placeRules.use.unknown')}</>;
  }
  const isOver = isOverCapacity(rule.capacityUnits, used);
  return (
    <>
      {t('inventory.placeRules.use.units', { used })}{' '}
      {rule.capacityUnits === null ? null : (
        <StatusChip tone={isOver ? 'error' : 'success'} shape={isOver ? 'octagon' : 'circle'}>
          {t(isOver ? 'inventory.placeRules.over' : 'inventory.placeRules.within')}
        </StatusChip>
      )}
    </>
  );
}

export function PlaceRulesTable({
  rows,
  zones,
  usedByPlace,
  onEdit,
}: {
  rows: readonly PlaceRuleView[];
  zones: readonly SelectOption<string>[];
  usedByPlace: ReadonlyMap<string, number>;
  /** Absent when the person may not save rules: the column of buttons is left out. */
  onEdit: ((rule: PlaceRuleView) => void) | undefined;
}) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.placeRules.table')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.placeRules.column.place')}</th>
          <th scope="col">{t('inventory.placeRules.column.zone')}</th>
          <th scope="col">{t('inventory.placeRules.column.capacity')}</th>
          <th scope="col">{t('inventory.placeRules.column.use')}</th>
          {onEdit === undefined ? null : (
            <th scope="col">{t('inventory.placeRules.column.action')}</th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((rule) => (
          <tr key={rule.locationId}>
            <td>
              {rule.code} · {rule.name}
            </td>
            <td>{zoneWords(rule.zoneKey, zones, t)}</td>
            <td>{capacityWords(rule.capacityUnits, t)}</td>
            <td>
              <UseCell rule={rule} used={usedByPlace.get(rule.locationId)} />
            </td>
            {onEdit === undefined ? null : (
              <td>
                <Button
                  size="small"
                  aria-label={t('inventory.placeRules.edit.place', { code: rule.code })}
                  onClick={() => {
                    onEdit(rule);
                  }}
                >
                  {t('inventory.placeRules.edit')}
                </Button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
