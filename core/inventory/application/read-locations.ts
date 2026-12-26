import {
  locationListQuerySchema,
  locationListSchema,
  type LocationList,
  type LocationRow,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { decodeLocationCursor, encodeLocationCursor } from '../domain/page-cursor';
import { pageLocations, queryLocationsByIds } from '../infra/location-list-queries';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

function toRow(row: {
  id: string;
  code: string;
  name: string;
  type: string;
  path: string;
}): LocationRow {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    path: row.path,
  };
}

function typesOf(type: string | undefined): string[] | undefined {
  return type?.split(',').filter((name) => name !== '');
}

/** One page of the caller's active locations by path; virtual types only when asked. */
export async function readLocations(
  reader: InventoryReader,
  query: unknown,
): Promise<LocationList> {
  const parsed = parseQuery(locationListQuerySchema, query);
  const after = decodeLocationCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageLocations(tx, {
      types: typesOf(parsed.type),
      search: parsed.search,
      after,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const last = page[page.length - 1];
    return locationListSchema.parse({
      rows: page.map(toRow),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeLocationCursor({ path: last.path, locationId: last.id })
          : null,
    });
  });
}

/**
 * Locations by id in one query, for the location ports of other modules. An inactive one comes back
 * too and says so, because older documents name it.
 */
export async function readLocationsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<(LocationRow & { branchId: string; active: boolean })[]> {
  const rows = await queryLocationsByIds(tx, ids);
  return rows.map((row) => ({ ...toRow(row), branchId: row.branchId, active: row.active }));
}
