import type { AppDatabase } from '@loomtiq/db';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';

/** Whether each item asked is kept in handling units. An item with no policy row is not. One query for the list. */
export async function readItemsKeptInUnits(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, boolean>> {
  const dimensions = await findTrackingDimensionsForItems(tx, itemIds);
  return new Map([...dimensions].map(([itemId, policy]) => [itemId, policy.handlingUnitTracked]));
}
