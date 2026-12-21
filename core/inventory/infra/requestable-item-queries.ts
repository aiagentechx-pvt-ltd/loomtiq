import { and, asc, eq, gt, ilike, inArray, or, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { ItemCursor } from '../domain/page-cursor';
import { itemCopy, itemVariantCopy } from './schema';

export interface RequestableItemRow {
  id: string;
  code: string;
  name: string;
  baseUnitId: string;
}

export interface RequestableItemFilter {
  readonly search: string | undefined;
  readonly after: ItemCursor | undefined;
  readonly limit: number;
}

/** `%`, `_` and `\` in a search term match themselves. */
export function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function matchesSearch(search: string): SQL | undefined {
  const pattern = `%${escapeLikeTerm(search)}%`;
  return or(ilike(itemCopy.code, pattern), ilike(itemCopy.name, pattern));
}

function comesAfter(cursor: ItemCursor): SQL | undefined {
  return or(
    gt(itemCopy.code, cursor.code),
    and(eq(itemCopy.code, cursor.code), gt(itemCopy.id, cursor.itemId)),
  );
}

/** Active items of the caller's tenant by code then id, one row past the page for the cursor. */
export function pageRequestableItems(
  tx: AppDatabase,
  filter: RequestableItemFilter,
): Promise<RequestableItemRow[]> {
  return tx
    .select({
      id: itemCopy.id,
      code: itemCopy.code,
      name: itemCopy.name,
      baseUnitId: itemCopy.baseUnitId,
    })
    .from(itemCopy)
    .where(
      and(
        eq(itemCopy.active, true),
        filter.search === undefined ? undefined : matchesSearch(filter.search),
        filter.after === undefined ? undefined : comesAfter(filter.after),
      ),
    )
    .orderBy(asc(itemCopy.code), asc(itemCopy.id))
    .limit(filter.limit);
}

export interface RequestableVariantRow {
  itemId: string;
  id: string;
  code: string;
  label: string;
}

/** The active variants of the given items by code then id, in one query. */
export function activeVariantsOfItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<RequestableVariantRow[]> {
  if (itemIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({
      itemId: itemVariantCopy.itemId,
      id: itemVariantCopy.id,
      code: itemVariantCopy.code,
      label: itemVariantCopy.label,
    })
    .from(itemVariantCopy)
    .where(and(inArray(itemVariantCopy.itemId, [...itemIds]), eq(itemVariantCopy.active, true)))
    .orderBy(asc(itemVariantCopy.code), asc(itemVariantCopy.id));
}
