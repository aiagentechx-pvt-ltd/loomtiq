import { inventoryReadLimits } from '@loomtiq/contracts';
import { listLocations, type PlaceFinder } from '@loomtiq/inventory/ui';

/** A search-as-you-type page of the branch's places of the given types, joined by commas. */
export function placeFinder(type: string): PlaceFinder {
  return async (search, pageToken) => {
    const list = await listLocations(fetch, {
      type,
      search,
      pageSize: inventoryReadLimits.pageSizeDefault,
      pageToken,
    });
    return {
      rows: list.rows.map((row) => ({ value: row.id, label: row.code })),
      nextPageToken: list.nextPageToken,
    };
  };
}
