import { and, asc, eq, inArray, notExists, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { location } from './schema';

const STORAGE_PLACE = 'storage';

export interface StoragePlaceRow {
  readonly id: string;
  readonly branchId: string;
  readonly code: string;
  readonly path: string;
}

/** The storage places of the branches where stock is kept: active, with no active place under them. */
export function isStoragePlaceOf(tx: AppDatabase, branchIds: readonly string[]): SQL | undefined {
  const child = alias(location, 'child_place');
  return and(
    inArray(location.branchId, [...branchIds]),
    eq(location.locationType, STORAGE_PLACE),
    eq(location.active, true),
    notExists(
      tx
        .select({ id: child.id })
        .from(child)
        .where(and(eq(child.parentId, location.id), eq(child.active, true))),
    ),
  );
}

/** The storage places of the branches by path, also those an open count freezes: they are as full as before. */
export async function findStoragePlaces(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<StoragePlaceRow[]> {
  if (branchIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      id: location.id,
      branchId: location.branchId,
      code: location.code,
      path: location.path,
    })
    .from(location)
    .where(isStoragePlaceOf(tx, branchIds))
    .orderBy(asc(location.path), asc(location.id));
  return rows.flatMap((row) => (row.branchId === null ? [] : [{ ...row, branchId: row.branchId }]));
}
