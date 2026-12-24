import { and, asc, eq } from 'drizzle-orm';
import type { UnitMappings } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { unitMapping } from './schema';

export type UnitMappingRow = typeof unitMapping.$inferSelect;

/** Writes one version of the set of a connection. An empty set has no rows. */
export async function insertUnitMappings(
  tx: AppDatabase,
  set: {
    readonly connection: { readonly id: string; readonly branchId: string };
    readonly setVersion: number;
    readonly rows: UnitMappings['rows'];
    readonly savedBy: { readonly id: string; readonly name: string };
    readonly stamp: WriteStamp;
  },
): Promise<UnitMappingRow[]> {
  if (set.rows.length === 0) {
    return [];
  }
  return tx
    .insert(unitMapping)
    .values(
      set.rows.map((row) => ({
        ...stampInsert(set.stamp),
        id: uuidv7(),
        branchId: set.connection.branchId,
        connectionId: set.connection.id,
        setVersion: set.setVersion,
        unitCode: row.unit,
        externalUnitCode: row.externalUnitCode,
        decimals: row.decimals,
        savedAt: set.stamp.at,
        savedById: set.savedBy.id,
        savedByName: set.savedBy.name,
      })),
    )
    .returning();
}

/** One saved version of the set of a connection, by unit code. */
export function findUnitMappings(
  tx: AppDatabase,
  set: { readonly connectionId: string; readonly setVersion: number },
): Promise<UnitMappingRow[]> {
  return tx
    .select()
    .from(unitMapping)
    .where(
      and(
        eq(unitMapping.connectionId, set.connectionId),
        eq(unitMapping.setVersion, set.setVersion),
      ),
    )
    .orderBy(asc(unitMapping.unitCode));
}
