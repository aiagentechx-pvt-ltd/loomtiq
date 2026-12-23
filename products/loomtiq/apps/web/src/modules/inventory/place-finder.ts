import { inventoryReadLimits, type LocationRow } from '@loomtiq/contracts';
import { listLocations, type PlaceFinder } from '@loomtiq/inventory/ui';

function finderLabelledBy(type: string, labelOf: (row: LocationRow) => string): PlaceFinder {
  return async (search, pageToken) => {
    const list = await listLocations(fetch, {
      type,
      search,
      pageSize: inventoryReadLimits.pageSizeDefault,
      pageToken,
    });
    return {
      rows: list.rows.map((row) => ({ value: row.id, label: labelOf(row) })),
      nextPageToken: list.nextPageToken,
    };
  };
}

/** A search-as-you-type page of the branch's places of the given types, joined by commas. */
export function placeFinder(type: string): PlaceFinder {
  return finderLabelledBy(type, (row) => row.code);
}

/** As `placeFinder`, with each place labelled by its path, which also says what it sits under. */
export function placePathFinder(type: string): PlaceFinder {
  return finderLabelledBy(type, (row) => row.path);
}
