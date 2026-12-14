import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { VirtualLocationType } from '../domain/location-type';
import { location } from './schema';

export interface LocationRecord {
  id: string;
  branchId: string;
  parentId: string | null;
  locationType: string;
  code: string;
  name: string;
  path: string;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export async function findLocation(tx: AppDatabase, id: string): Promise<LocationRecord | null> {
  const rows = await tx.select().from(location).where(eq(location.id, id)).limit(1);
  return rows[0] ? locationRecord(rows[0]) : null;
}

/** Locations for the given ids; missing ids are absent from the map. */
export async function findLocations(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, LocationRecord>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(location)
    .where(inArray(location.id, [...ids]));
  return new Map(rows.map((row) => [row.id, locationRecord(row)]));
}

function locationRecord(row: typeof location.$inferSelect): LocationRecord {
  const {
    id,
    branchId,
    parentId,
    locationType,
    code,
    name,
    path,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  } = row;
  return {
    id,
    branchId,
    parentId,
    locationType,
    code,
    name,
    path,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  };
}

export async function insertLocation(
  tx: AppDatabase,
  input: {
    id: string;
    branchId: string;
    parentId: string | null;
    locationType: string;
    code: string;
    name: string;
    path: string;
    tenantId: string;
    actorId: string;
    at: Date;
  },
): Promise<void> {
  await tx.insert(location).values({
    id: input.id,
    tenantId: input.tenantId,
    branchId: input.branchId,
    parentId: input.parentId,
    locationType: input.locationType,
    code: input.code,
    name: input.name,
    path: input.path,
    active: true,
    version: 1,
    createdAt: input.at,
    createdBy: input.actorId,
    updatedAt: input.at,
    updatedBy: input.actorId,
  });
}

/**
 * The branch's one location of a virtual type, made on first use. The partial unique index
 * `location_one_per_branch_type_uidx` keeps it to one even when two commands race.
 */
export async function ensureVirtualLocation(
  tx: AppDatabase,
  stamp: WriteStamp,
  placement: { branchId: string; type: VirtualLocationType },
): Promise<string> {
  const { branchId, type } = placement;
  await tx
    .insert(location)
    .values({
      id: uuidv7(),
      ...stampInsert(stamp),
      branchId,
      parentId: null,
      locationType: type,
      code: type,
      name: type.charAt(0).toUpperCase() + type.slice(1),
      path: type,
      active: true,
    })
    .onConflictDoNothing();
  const rows = await tx
    .select({ id: location.id })
    .from(location)
    .where(and(eq(location.branchId, branchId), eq(location.locationType, type)))
    .limit(1);
  const found = rows[0];
  if (!found) {
    throw new Error(`The ${type} location of branch ${branchId} was not visible after the insert.`);
  }
  return found.id;
}
