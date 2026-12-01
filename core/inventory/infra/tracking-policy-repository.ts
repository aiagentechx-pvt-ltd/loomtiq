import { eq, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { trackingPolicy } from './schema';

/** Whether the item needs inspection. Null when it has no policy row. */
export async function findInspectionRequired(
  tx: AppDatabase,
  itemId: string,
): Promise<boolean | null> {
  const rows = await tx
    .select({ inspectionRequired: trackingPolicy.inspectionRequired })
    .from(trackingPolicy)
    .where(eq(trackingPolicy.itemId, itemId))
    .limit(1);
  return rows[0]?.inspectionRequired ?? null;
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
