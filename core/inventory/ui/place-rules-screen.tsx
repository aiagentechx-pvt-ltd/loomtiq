import { useState } from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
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
import { usePlacesWithoutZone } from './use-places-without-zone';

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
  onEdit: ((rule: PlaceRuleRow) => void) | undefined;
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

interface PlaceRulesCardProps {
  rules: ReturnType<typeof usePlaceRules>;
  placesWithoutZone: ReturnType<typeof usePlacesWithoutZone>;
  zones: readonly SelectOption<string>[];
  usedByPlace: ReadonlyMap<string, number>;
  placeReads: PlaceReads | undefined;
  onEdit: ((rule: PlaceRuleRow) => void) | undefined;
  /** Opens the place found with the picker. */
  onPick: (rule: PlaceRuleDraft) => void;
}

/** The card with the filter, and below it the rules or, for the no-zone filter, the places with no zone. */
function PlaceRulesCard({
  rules,
  placesWithoutZone,
  zones,
  usedByPlace,
  placeReads,
  onEdit,
  onPick,
}: PlaceRulesCardProps) {
  const t = useMessages();
  const [zoneFilter, setZoneFilter] = useState<string>(allZonesFilter);
  const showsPlacesWithoutZone = zoneFilter === noZoneFilter;
  return (
    <PlanTableCard
      label={t('inventory.placeRules.title')}
      toolbar={
        <PlaceRulesToolbar
          zones={zones}
          zoneFilter={zoneFilter}
          onZoneFilterChange={setZoneFilter}
          placeReads={placeReads}
          rules={rules.state.kind === 'ready' ? rules.state.value.rows : null}
          onEdit={onPick}
        />
      }
      footer={
        showsPlacesWithoutZone && placesWithoutZone.hasMore ? (
          <PagedLoadMore state={placesWithoutZone.state} onLoadMore={placesWithoutZone.loadMore} />
        ) : undefined
      }
    >
      {showsPlacesWithoutZone ? (
        <PlacesWithoutZone
          state={placesWithoutZone.state}
          zones={zones}
          usedByPlace={usedByPlace}
          onEdit={onEdit}
          onRetry={placesWithoutZone.retry}
        />
      ) : (
        <PlaceRulesResults
          state={rules.state}
          zones={zones}
          zoneFilter={zoneFilter}
          usedByPlace={usedByPlace}
          onEdit={onEdit}
          onClearFilter={() => {
            setZoneFilter(allZonesFilter);
          }}
          onRetry={rules.reload}
        />
      )}
    </PlanTableCard>
  );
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
  const rules = usePlaceRules(api);
  // Read here, not in its table: its Load more goes in the card's footer, and a save reads it again.
  const placesWithoutZone = usePlacesWithoutZone(api);
  const [editing, setEditing] = useState<PlaceRuleDraft | null>(null);

  function closeAndReload() {
    setEditing(null);
    rules.reload();
    placesWithoutZone.retry();
  }

  return (
    <>
      <PlaceRulesCard
        rules={rules}
        placesWithoutZone={placesWithoutZone}
        zones={zones}
        usedByPlace={usedByPlace}
        placeReads={canSave ? placeReads : undefined}
        onEdit={canSave ? setEditing : undefined}
        onPick={(rule) => {
          // The picker's read can end after another place was opened; that one stays.
          setEditing((opened) => opened ?? rule);
        }}
      />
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
