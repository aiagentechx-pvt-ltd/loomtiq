import { useCallback } from 'react';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { DispatchStatus, ShippingApi } from './shipping-api';

/**
 * The two reads of the board. The list has no paging yet: it is the newest 100 of the tab's status,
 * so there is never a next page. Each tab asks for its own status, so an old ready dispatch is never
 * crowded out. The tiles count the newest page of every status, whichever tab is open; their read is
 * started after the tab's own, so that read goes first.
 */
export function useDispatchReads(
  api: Pick<ShippingApi, 'dispatches'>,
  status: DispatchStatus | undefined,
) {
  const readTab = useCallback(
    async () => ({ rows: (await api.dispatches(status)).rows, nextPageToken: null }),
    [api, status],
  );
  const tab = usePagedLoad(readTab);
  const readAll = useCallback(
    async () => ({ rows: (await api.dispatches()).rows, nextPageToken: null }),
    [api],
  );
  const everyStatus = usePagedLoad(readAll);

  return {
    state: tab.state,
    retry: tab.retry,
    tilesState: everyStatus.state,
    /** After a change: both reads run again. */
    reload: () => {
      tab.retry();
      everyStatus.retry();
    },
  };
}
