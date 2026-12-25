import type { AppDatabase } from '@loomtiq/db';
import { findInspectionRequiredForItems } from '../infra/tracking-policy-repository';

/** The items among those asked that must be inspected before their stock is used. One query for the list. */
export async function readItemsToInspect(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const inspectionRequired = await findInspectionRequiredForItems(tx, itemIds);
  return new Set(
    [...inspectionRequired].flatMap(([itemId, required]) => (required ? [itemId] : [])),
  );
}
