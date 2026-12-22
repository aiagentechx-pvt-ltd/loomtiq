import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { placeRule } from './place-rule-schema';
import { location } from './schema';

export interface PlaceRuleRecord {
  id: string;
  locationId: string;
  zoneKey: string | null;
  capacityUnits: number | null;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export interface PlaceRuleSettings {
  zoneKey: string | null;
  capacityUnits: number | null;
}

/** The rule stored for a place, or null. */
export async function findPlaceRule(
  tx: AppDatabase,
  locationId: string,
): Promise<PlaceRuleRecord | null> {
  const [row] = await tx
    .select({
      id: placeRule.id,
      locationId: placeRule.locationId,
      zoneKey: placeRule.zoneKey,
      capacityUnits: placeRule.capacityUnits,
      version: placeRule.version,
      updatedAt: placeRule.updatedAt,
      updatedBy: placeRule.updatedBy,
    })
    .from(placeRule)
    .where(eq(placeRule.locationId, locationId))
    .limit(1);
  return row ?? null;
}

/** How many rules the branch holds. */
export async function countPlaceRules(tx: AppDatabase, branchId: string): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(placeRule)
    .where(eq(placeRule.branchId, branchId));
  return row?.total ?? 0;
}

/** Stores a first rule for the place and returns its id; null when another command stored one first. */
export async function insertPlaceRule(
  tx: AppDatabase,
  stamp: WriteStamp,
  rule: PlaceRuleSettings & { branchId: string; locationId: string },
): Promise<string | null> {
  const [row] = await tx
    .insert(placeRule)
    .values({ id: uuidv7(), ...stampInsert(stamp), version: 1, ...rule })
    .onConflictDoNothing({ target: [placeRule.tenantId, placeRule.locationId] })
    .returning({ id: placeRule.id });
  return row?.id ?? null;
}

/** Changes the rule when it still has the version the caller read; false when it does not. */
export async function updatePlaceRule(
  tx: AppDatabase,
  stamp: WriteStamp,
  change: PlaceRuleSettings & { id: string; expectedVersion: number },
): Promise<boolean> {
  const rows = await tx
    .update(placeRule)
    .set({
      zoneKey: change.zoneKey,
      capacityUnits: change.capacityUnits,
      ...stampUpdate(stamp),
      version: sql`${placeRule.version} + 1`,
    })
    .where(and(eq(placeRule.id, change.id), eq(placeRule.version, change.expectedVersion)))
    .returning({ id: placeRule.id });
  return rows.length === 1;
}

/**
 * The rules of the branch's places at the given paths, by path, in one statement. Callers pass a
 * place's own path and every ancestor path, so the nearest rule can be picked without a second read.
 */
export async function findPlaceRulesAtPaths(
  tx: AppDatabase,
  branchId: string,
  paths: readonly string[],
): Promise<ReadonlyMap<string, PlaceRuleSettings>> {
  if (paths.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      path: location.path,
      zoneKey: placeRule.zoneKey,
      capacityUnits: placeRule.capacityUnits,
    })
    .from(placeRule)
    .innerJoin(location, eq(location.id, placeRule.locationId))
    .where(and(eq(placeRule.branchId, branchId), inArray(location.path, [...paths])));
  return new Map(
    rows.map((row) => [row.path, { zoneKey: row.zoneKey, capacityUnits: row.capacityUnits }]),
  );
}

/** A rule with the place it belongs to. */
export interface PlaceRuleWithPlace extends PlaceRuleSettings {
  locationId: string;
  code: string;
  name: string;
  path: string;
  version: number;
}

/**
 * Every rule the caller can see, with its place, by path, in one statement (a branch holds at most
 * 2,000). Row-level security keeps it to the caller's branches.
 */
export function findPlaceRulesWithPlaces(tx: AppDatabase): Promise<PlaceRuleWithPlace[]> {
  return tx
    .select({
      locationId: placeRule.locationId,
      code: location.code,
      name: location.name,
      path: location.path,
      zoneKey: placeRule.zoneKey,
      capacityUnits: placeRule.capacityUnits,
      version: placeRule.version,
    })
    .from(placeRule)
    .innerJoin(location, eq(location.id, placeRule.locationId))
    .orderBy(asc(location.path), asc(placeRule.id));
}
