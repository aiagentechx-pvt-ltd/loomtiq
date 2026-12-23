import {
  EmptyState,
  ErrorState,
  LoadingState,
  type PagedState,
  type SelectOption,
} from '@loomtiq/ui/form';
import type { PlaceRuleRow } from './place-rule-draft';
import { PlaceRulesTable } from './place-rules-table';

/** The places no zone applies to, with a rule or not, so none is forgotten before stock goes there. */
export function PlacesWithoutZone({
  state,
  zones,
  usedByPlace,
  onEdit,
  onRetry,
}: {
  state: PagedState<PlaceRuleRow>;
  zones: readonly SelectOption<string>[];
  usedByPlace: ReadonlyMap<string, number>;
  onEdit: ((place: PlaceRuleRow) => void) | undefined;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.placeRules.error.withoutZone" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.placeRules.empty.withoutZone" />;
  }
  return (
    <PlaceRulesTable rows={state.rows} zones={zones} usedByPlace={usedByPlace} onEdit={onEdit} />
  );
}
