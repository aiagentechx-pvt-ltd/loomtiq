import type { AppDatabase } from '@loomtiq/db';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';

/** Whether each item asked is tracked by lot. An item with no policy row is not. One query for the list. */
export async function readItemsTrackedByLot(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, boolean>> {
  const dimensions = await findTrackingDimensionsForItems(tx, itemIds);
  return new Map([...dimensions].map(([itemId, policy]) => [itemId, policy.lotTracked]));
}
