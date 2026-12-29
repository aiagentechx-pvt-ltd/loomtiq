import { useCallback, useEffect, useMemo, useState } from 'react';
import { inventoryReadLimits, type StockQuery } from '@loomtiq/contracts';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';
import type { StockFilterValues } from './stock-filters';

/** How long typing in the search field must pause before stock is asked for. */
const STOCK_SEARCH_DEBOUNCE_MS = 300;

function stockQuery(filters: StockFilterValues, pageToken: string | undefined): StockQuery {
  const search = filters.search.trim();
  return {
    pageSize: inventoryReadLimits.pageSizeDefault,
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

/** The search text once typing has paused; the other filters need no wait. */
function useSettledSearch(search: string): string {
  const [settled, setSettled] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(search);
    }, STOCK_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [search]);
  return settled;
}

/** The filters as sent: the search text once typing has paused, the other values as they are. */
function useSentFilters(filters: StockFilterValues): StockFilterValues {
  const settledSearch = useSettledSearch(filters.search);
  const { locationId, status, stateKey, groupBy } = filters;
  // Keyed on the values, so typing in the search field alone does not change what is sent.
  return useMemo(
    () => ({ search: settledSearch, locationId, status, stateKey, groupBy }),
    [settledSearch, locationId, status, stateKey, groupBy],
  );
}

/** The pages of stock for the filters, read again whenever the values sent change. */
export function useStockPages(api: InventoryReadApi, filters: StockFilterValues) {
  const sentFilters = useSentFilters(filters);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.stock(stockQuery(sentFilters, pageToken)),
    [api, sentFilters],
  );
  return usePagedLoad(fetchPage);
}
