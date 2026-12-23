import { useCallback } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
  Stack,
  usePagedLoad,
  type SelectOption,
} from '@loomtiq/ui/form';
import type { PlaceRuleApi } from './http-place-rule-api';
import type { PlaceRuleRow } from './place-rule-draft';
import { PlaceRulesTable } from './place-rules-table';

/** The places no zone applies to, with a rule or not, so none is forgotten before stock goes there. */
export function PlacesWithoutZone({
  api,
  zones,
  usedByPlace,
  onEdit,
}: {
  api: PlaceRuleApi;
  zones: readonly SelectOption<string>[];
  usedByPlace: ReadonlyMap<string, number>;
  onEdit: ((place: PlaceRuleRow) => void) | undefined;
}) {
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.withoutZone({ pageSize: inventoryReadLimits.pageSizeDefault, pageToken }),
    [api],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);

  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="inventory.placeRules.error.withoutZone" onRetry={retry} />;
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.placeRules.empty.withoutZone" />;
  }
  return (
    <Stack gap="small">
      <PlaceRulesTable rows={state.rows} zones={zones} usedByPlace={usedByPlace} onEdit={onEdit} />
      <PagedLoadMore state={state} onLoadMore={loadMore} />
    </Stack>
  );
}
