import type { StockQuery } from '@loomtiq/contracts';
import type { StockFilterValues } from './stock-filters';

/** The chosen filters as the server takes them; an empty choice is left out. */
export function stockFilterQuery(
  filters: StockFilterValues,
): Omit<StockQuery, 'pageSize' | 'pageToken'> {
  const search = filters.search.trim();
  return {
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
  };
}

export interface StockPageRequest {
  pageSize: number;
  pageToken: string | undefined;
}

/** One page of the stock that matches the filters. */
export function stockQuery(
  filters: StockFilterValues,
  { pageSize, pageToken }: StockPageRequest,
): StockQuery {
  return {
    pageSize,
    ...stockFilterQuery(filters),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}
