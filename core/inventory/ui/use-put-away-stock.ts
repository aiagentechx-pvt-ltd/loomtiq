import { useCallback } from 'react';
import { inventoryReadLimits, type StockLine, type StockQuery } from '@loomtiq/contracts';
import { usePagedLoad, type PagedState } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';

/** Released stock still waits in a quality location; the server filters, so paging stays right. */
const releasedInQuality: Pick<StockQuery, 'locationType' | 'status'> = {
  locationType: 'quality',
  status: 'available',
};

/** Pages through the lines a storekeeper can put away. `reload` fetches the list again. */
export function usePutAwayStock(api: InventoryReadApi): {
  state: PagedState<StockLine>;
  loadMore: () => void;
  reload: () => void;
} {
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.stock({
        ...releasedInQuality,
        pageSize: inventoryReadLimits.pageSizeDefault,
        ...(pageToken === undefined ? {} : { pageToken }),
      }),
    [api],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  return { state, loadMore, reload: retry };
}
