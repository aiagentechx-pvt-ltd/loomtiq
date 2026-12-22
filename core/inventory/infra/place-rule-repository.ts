import { and, count, eq, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { placeRule } from './place-rule-schema';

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
