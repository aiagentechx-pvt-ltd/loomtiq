import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { location } from './schema';

const physicalTypes = [...physicalLocationTypes];

export interface LocationListRow {
  id: string;
  code: string;
  name: string;
  type: string;
  path: string;
}

/** Active locations in scope, ordered by path. Virtual types only when asked. */
export async function listLocations(
  tx: AppDatabase,
  type: string | undefined,
): Promise<LocationListRow[]> {
  return tx
    .select({
      id: location.id,
      code: location.code,
      name: location.name,
      type: location.locationType,
      path: location.path,
    })
    .from(location)
    .where(
      and(
        eq(location.active, true),
        type === undefined
          ? inArray(location.locationType, physicalTypes)
          : eq(location.locationType, type),
      ),
    )
    .orderBy(asc(location.path));
}

/** Locations by id in one query (for purchasing's port). */
export async function queryLocationsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<LocationListRow[]> {
  if (ids.length === 0) {
    return [];
  }
  return tx
    .select({
      id: location.id,
      code: location.code,
      name: location.name,
      type: location.locationType,
      path: location.path,
    })
    .from(location)
    .where(inArray(location.id, [...ids]))
    .orderBy(asc(location.path));
}
