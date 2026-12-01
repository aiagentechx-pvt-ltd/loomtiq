import {
  locationListQuerySchema,
  locationListSchema,
  type LocationList,
  type LocationRow,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { listLocations, queryLocationsByIds } from '../infra/location-list-queries';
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

/** Active locations of the caller's scope; virtual types only when asked. */
export async function readLocations(
  reader: InventoryReader,
  query: unknown,
): Promise<LocationList> {
  const parsed = parseQuery(locationListQuerySchema, query);
  return readInScope(reader, async (tx) => {
    const rows = await listLocations(tx, parsed.type);
    return locationListSchema.parse({ rows: rows.map(toRow) });
  });
}

/** Locations by id in one query (purchasing's location port). */
export async function readLocationsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<LocationRow[]> {
  const rows = await queryLocationsByIds(tx, ids);
  return rows.map(toRow);
}
