import {
  itemDetailSchema,
  itemVariantDetailSchema,
  masterPartyLimits,
  type AttributeValue,
  type ItemData,
  type ItemDetail,
  type ItemVariantDetail,
  type MasterPartyData,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ItemDefinitionTopics } from '../domain/pack';
import { findCurrentValues } from '../infra/attribute-value-repository';
import { findItemsByCodes, findItemsByIds, findVariantsByItemIds } from '../infra/item-repository';
import { findPartiesByCodes, findPartiesByIds } from '../infra/party-repository';
import { resolveVariantAttributes } from './attribute-resolve';
import { invalid } from './deps';
import { toItemData, toPartyData, toVariantData } from './map';

function assertWithinLimit(field: 'ids' | 'codes', values: readonly string[]): void {
  if (values.length > masterPartyLimits.lookupIdsMax) {
    throw invalid(field, `Look up at most ${masterPartyLimits.lookupIdsMax} ${field} at a time.`);
  }
}

/** Parties by id, one query. Unknown ids are left out. */
export async function readPartiesByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<MasterPartyData[]> {
  assertWithinLimit('ids', ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findPartiesByIds(tx, ids)).map(toPartyData);
}

/** Items by id, one query. Unknown ids are left out. */
export async function readItemsByIds(tx: AppDatabase, ids: readonly string[]): Promise<ItemData[]> {
  assertWithinLimit('ids', ids);
  if (ids.length === 0) {
    return [];
  }
  return (await findItemsByIds(tx, ids)).map(toItemData);
}

/** Parties by code, ignoring case, one query. Unknown codes are left out. */
export async function readPartiesByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<MasterPartyData[]> {
  assertWithinLimit('codes', codes);
  if (codes.length === 0) {
    return [];
  }
  return (await findPartiesByCodes(tx, codes)).map(toPartyData);
}

/** Items by code, ignoring case, one query. Unknown codes are left out. */
export async function readItemsByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<ItemData[]> {
  assertWithinLimit('codes', codes);
  if (codes.length === 0) {
    return [];
  }
  return (await findItemsByCodes(tx, codes)).map(toItemData);
}

/** Items by id with their own current values, two queries. Unknown ids are left out. */
export async function readItemDetails(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ItemDetail[]> {
  const items = await readItemsByIds(tx, ids);
  const valuesOf = await readValuesBySubject(tx, ids);
  return items.map((item) => itemDetailSchema.parse({ ...item, attributes: valuesOf(item.id) }));
}

/**
 * Every variant of the items, active or not, with the values that apply to it, two queries. Unknown
 * ids are left out.
 */
export async function readVariantDetails(
  tx: AppDatabase,
  itemIds: readonly string[],
  definitions: ItemDefinitionTopics,
): Promise<ItemVariantDetail[]> {
  assertWithinLimit('ids', itemIds);
  if (itemIds.length === 0) {
    return [];
  }
  const variants = await findVariantsByItemIds(tx, itemIds);
  const valuesOf = await readValuesBySubject(tx, itemIds);
  return variants.map((variant) =>
    itemVariantDetailSchema.parse({
      ...toVariantData(variant),
      attributes: resolveVariantAttributes(definitions, {
        own: valuesOf(variant.id),
        item: valuesOf(variant.itemId),
      }),
    }),
  );
}

/** The current values of the items and their variants, looked up by the id each belongs to. */
async function readValuesBySubject(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<(subjectId: string) => AttributeValue[]> {
  const valuesBySubject = new Map<string, AttributeValue[]>();
  for (const { itemId, variantId, attribute } of await findCurrentValues(tx, itemIds)) {
    const subjectId = variantId ?? itemId;
    valuesBySubject.set(subjectId, [...(valuesBySubject.get(subjectId) ?? []), attribute]);
  }
  return (subjectId) => valuesBySubject.get(subjectId) ?? [];
}
