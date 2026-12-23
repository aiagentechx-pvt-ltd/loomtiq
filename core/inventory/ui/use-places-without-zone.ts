import { useCallback } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { PlaceRuleApi } from './http-place-rule-api';

/** The places no zone applies to, a page at a time; `retry` reads them again from the first page. */
export function usePlacesWithoutZone(api: PlaceRuleApi) {
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.withoutZone({ pageSize: inventoryReadLimits.pageSizeDefault, pageToken }),
    [api],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  return {
    state,
    loadMore,
    retry,
    hasMore: state.kind === 'ready' && state.nextPageToken !== null,
  };
}
