import { and, asc, eq, gt, ilike, inArray, or, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import type { LocationCursor } from '../domain/page-cursor';
import { escapeLikeTerm } from './requestable-item-queries';
import { location } from './schema';

const physicalTypes = [...physicalLocationTypes];

export interface LocationListRow {
  id: string;
  code: string;
  name: string;
  type: string;
  path: string;
}

export interface LocationByIdRow extends LocationListRow {
  branchId: string;
  active: boolean;
}

export interface LocationPageFilter {
  /** Types to list; undefined means every physical type. */
  readonly types: readonly string[] | undefined;
  readonly search: string | undefined;
  readonly after: LocationCursor | undefined;
  readonly limit: number;
}

function matchesSearch(search: string): SQL | undefined {
  const pattern = `%${escapeLikeTerm(search)}%`;
  return or(ilike(location.code, pattern), ilike(location.name, pattern));
}

/** Past the cursor's place, in path then id order. */
export function comesAfter(cursor: LocationCursor): SQL | undefined {
  return or(
    gt(location.path, cursor.path),
    and(eq(location.path, cursor.path), gt(location.id, cursor.locationId)),
  );
}

/** Active locations in scope by path then id, one row past the page for the cursor. */
export async function pageLocations(
  tx: AppDatabase,
  filter: LocationPageFilter,
): Promise<LocationListRow[]> {
  const types = filter.types ?? physicalTypes;
  if (types.length === 0) {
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
    .where(
      and(
        eq(location.active, true),
        inArray(location.locationType, [...types]),
        filter.search === undefined ? undefined : matchesSearch(filter.search),
        filter.after === undefined ? undefined : comesAfter(filter.after),
      ),
    )
    .orderBy(asc(location.path), asc(location.id))
    .limit(filter.limit);
}

/** Locations by id in one query, active or not, each with its branch. */
export async function queryLocationsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<LocationByIdRow[]> {
  if (ids.length === 0) {
    return [];
  }
  return tx
    .select({
      id: location.id,
      branchId: location.branchId,
      active: location.active,
      code: location.code,
      name: location.name,
      type: location.locationType,
      path: location.path,
    })
    .from(location)
    .where(inArray(location.id, [...ids]))
    .orderBy(asc(location.path));
}
