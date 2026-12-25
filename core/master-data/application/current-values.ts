import type { AttributeValue } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findCurrentValues } from '../infra/attribute-value-repository';

/** The current values that belong to one item or one variant, by its id. */
export type ValuesOf = (subjectId: string) => readonly AttributeValue[];

/** The current values of the items and of all their variants, one query. */
export async function readCurrentValues(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ValuesOf> {
  const valuesBySubject = new Map<string, AttributeValue[]>();
  for (const { itemId, variantId, attribute } of await findCurrentValues(tx, itemIds)) {
    const subjectId = variantId ?? itemId;
    valuesBySubject.set(subjectId, [...(valuesBySubject.get(subjectId) ?? []), attribute]);
  }
  return (subjectId) => valuesBySubject.get(subjectId) ?? [];
}
