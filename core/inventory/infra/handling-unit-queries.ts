import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { location } from './schema';

/** The place a handling unit sits at, as the unit view shows it. */
export interface UnitPlaceRow {
  readonly id: string;
  readonly code: string;
  readonly path: string;
}

/** One place in the caller's scope, or null when it is not visible. Reads only. */
export async function findUnitPlace(
  tx: AppDatabase,
  locationId: string,
): Promise<UnitPlaceRow | null> {
  const rows = await tx
    .select({ id: location.id, code: location.code, path: location.path })
    .from(location)
    .where(eq(location.id, locationId));
  return rows[0] ?? null;
}
