import { useState } from 'react';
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
import type { PlaceReads, PlaceRuleDraft, PlaceRuleRow } from './place-rule-draft';
import { PlaceRulesTable } from './place-rules-table';
import {
  allZonesFilter,
  noZoneFilter,
  PlaceRulesToolbar,
  rulesInZone,
} from './place-rules-toolbar';
import { PlacesWithoutZone } from './places-without-zone';
import { usePlaceRules } from './use-place-rules';

const noZones: readonly SelectOption<string>[] = [];
const noUse: ReadonlyMap<string, number> = new Map();

function PlaceRulesResults({
  api,
  readCount,
  state,
  zones,
  zoneFilter,
  usedByPlace,
  onEdit,
  onZoneFilterChange,
  onRetry,
}: {
  api: PlaceRuleApi;
  /** Goes up whenever the rules are read again; the places with no zone are then read again too. */
  readCount: number;
  state: ReturnType<typeof usePlaceRules>['state'];
  zones: readonly SelectOption<string>[];
  zoneFilter: string;
  usedByPlace: ReadonlyMap<string, number>;
  onEdit: ((rule: PlaceRuleRow) => void) | undefined;
  onZoneFilterChange: (zoneFilter: string) => void;
  onRetry: () => void;
}) {
  if (zoneFilter === noZoneFilter) {
    return (
      <PlacesWithoutZone
        key={readCount}
        api={api}
        zones={zones}
        usedByPlace={usedByPlace}
        onEdit={onEdit}
      />
    );
  }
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
        onAction={() => {
          onZoneFilterChange(allZonesFilter);
        }}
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
  /** Finds places, each labelled by its path, and reads what applies to one. Without it only places with a rule can be set. */
  placeReads?: PlaceReads;
}

/** Zone and capacity of each place with a rule; the warehouse manager changes them, finds a place to give it its first rule, and lists the places with no zone. */
export function PlaceRulesScreen({
  api,
  canSave,
  zones = noZones,
  usedByPlace = noUse,
  placeReads,
}: PlaceRulesScreenProps) {
  const t = useMessages();
  const { state, readCount, reload } = usePlaceRules(api);
  const [zoneFilter, setZoneFilter] = useState<string>(allZonesFilter);
  const [editing, setEditing] = useState<PlaceRuleDraft | null>(null);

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
            placeReads={canSave ? placeReads : undefined}
            rules={state.kind === 'ready' ? state.value.rows : null}
            onEdit={(rule) => {
              // The picker's read can end after another place was opened; that one stays.
              setEditing((opened) => opened ?? rule);
            }}
          />
        }
      >
        <PlaceRulesResults
          api={api}
          readCount={readCount}
          state={state}
          zones={zones}
          zoneFilter={zoneFilter}
          usedByPlace={usedByPlace}
          onEdit={canSave ? setEditing : undefined}
          onZoneFilterChange={setZoneFilter}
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
