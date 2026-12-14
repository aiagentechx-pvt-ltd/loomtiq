import { inArray, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { trackingPolicy } from './schema';

/** The inspection flag of each item that has a policy row; items with none are absent. */
export async function findInspectionRequiredForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, boolean>> {
  if (itemIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      inspectionRequired: trackingPolicy.inspectionRequired,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...itemIds]));
  return new Map(rows.map((row) => [row.itemId, row.inspectionRequired]));
}

/** Sets the flag, creating the policy row for the item or bumping its version. */
export async function upsertInspectionRequired(
  tx: AppDatabase,
  stamp: WriteStamp,
  policy: { itemId: string; inspectionRequired: boolean },
): Promise<void> {
  await tx
    .insert(trackingPolicy)
    .values({ id: uuidv7(), ...stampInsert(stamp), ...policy })
    .onConflictDoUpdate({
      target: [trackingPolicy.tenantId, trackingPolicy.itemId],
      set: {
        inspectionRequired: policy.inspectionRequired,
        ...stampUpdate(stamp),
        version: sql`${trackingPolicy.version} + 1`,
      },
    });
}
