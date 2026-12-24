import { useCallback } from 'react';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { IntegrationApi } from './integration-api';

/** The document opened from the queue. A late answer for the one before it is not shown. */
export function useDeliveryDetail(
  api: Pick<IntegrationApi, 'delivery'>,
  deliveryId: string | undefined,
) {
  const readDetail = useCallback(
    async () => ({
      rows: deliveryId === undefined ? [] : [await api.delivery(deliveryId)],
      nextPageToken: null,
    }),
    [api, deliveryId],
  );
  // `useLoaded` has no retry, so the one document is read as a page of one row.
  const { state, retry } = usePagedLoad(readDetail);
  return {
    kind: state.kind,
    detail: state.kind === 'ready' ? (state.rows[0] ?? null) : null,
    reload: retry,
  };
}

export type OpenedDetail = ReturnType<typeof useDeliveryDetail>;
