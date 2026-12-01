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
