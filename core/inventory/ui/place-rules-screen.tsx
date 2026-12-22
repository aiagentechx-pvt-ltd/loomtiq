import { useState } from 'react';
import type { PlaceRuleView } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PlaceRuleApi } from './http-place-rule-api';
import { PlaceRuleDialog } from './place-rule-dialog';
import { PlaceRulesTable } from './place-rules-table';
import { allZonesFilter, PlaceRulesToolbar, rulesInZone } from './place-rules-toolbar';
import { usePlaceRules } from './use-place-rules';

const noZones: readonly SelectOption<string>[] = [];
const noUse: ReadonlyMap<string, number> = new Map();

function PlaceRulesResults({
  state,
  zones,
  zoneFilter,
  usedByPlace,
  onEdit,
  onClearFilter,
  onRetry,
}: {
  state: ReturnType<typeof usePlaceRules>['state'];
  zones: readonly SelectOption<string>[];
  zoneFilter: string;
  usedByPlace: ReadonlyMap<string, number>;
  onEdit: ((rule: PlaceRuleView) => void) | undefined;
  onClearFilter: () => void;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.placeRules.error.load" onRetry={onRetry} />;
  }
  const rows = rulesInZone(state.value.rows, zoneFilter);
  if (rows.length === 0 && zoneFilter !== allZonesFilter) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="inventory.placeRules.empty.filter"
        actionKey="list.clearFilters"
        onAction={onClearFilter}
      />
    );
  }
  if (rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.placeRules.empty" />;
  }
  return <PlaceRulesTable rows={rows} zones={zones} usedByPlace={usedByPlace} onEdit={onEdit} />;
}

export interface PlaceRulesScreenProps {
  api: PlaceRuleApi;
  /** The person may save rules; without it the table is read-only. */
  canSave: boolean;
  /** The zones of the pack's place-zones topic, with their words, as the host resolves them. */
  zones?: readonly SelectOption<string>[];
  /** Units in each place by place id, as the rack read gives them; a place without one shows "Not read". */
  usedByPlace?: ReadonlyMap<string, number>;
}

/** Zone and capacity of each place with a rule; the warehouse manager changes them and sees places with no zone. */
export function PlaceRulesScreen({
  api,
  canSave,
  zones = noZones,
  usedByPlace = noUse,
}: PlaceRulesScreenProps) {
  const t = useMessages();
  const { state, reload } = usePlaceRules(api);
  const [zoneFilter, setZoneFilter] = useState<string>(allZonesFilter);
  const [editing, setEditing] = useState<PlaceRuleView | null>(null);

  function closeAndReload() {
    setEditing(null);
    reload();
  }

  return (
    <>
      <PlanTableCard
        label={t('inventory.placeRules.title')}
        toolbar={
          <PlaceRulesToolbar
            zones={zones}
            zoneFilter={zoneFilter}
            onZoneFilterChange={setZoneFilter}
          />
        }
      >
        <PlaceRulesResults
          state={state}
          zones={zones}
          zoneFilter={zoneFilter}
          usedByPlace={usedByPlace}
          onEdit={canSave ? setEditing : undefined}
          onClearFilter={() => {
            setZoneFilter(allZonesFilter);
          }}
          onRetry={reload}
        />
      </PlanTableCard>
      {editing === null ? null : (
        <PlaceRuleDialog
          api={api}
          rule={editing}
          zones={zones}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={closeAndReload}
          onReload={closeAndReload}
        />
      )}
    </>
  );
}
