import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  ilike,
  isNull,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { ItemDefinitionTopics } from '../domain/pack';
import { itemRecord, type ItemRecord } from './item-repository';
import { attributeValue, item, itemVariant } from './schema';

/** The filters that the counts per status follow too. */
export interface ItemFilter {
  readonly search?: string;
  readonly itemClass?: string;
}

export interface ItemPageFilter extends ItemFilter {
  readonly active?: boolean;
  /** Set to list only the items that miss an attribute their class requires. */
  readonly incompleteBy?: ItemDefinitionTopics;
  readonly afterCode?: string;
  readonly limit: number;
}

/** One page by code, ignoring case. A code is unique ignoring case, so it marks the page's end. */
export async function pageItemsByCode(
  tx: AppDatabase,
  filter: ItemPageFilter,
): Promise<ItemRecord[]> {
  const code = sql<string>`lower(${item.code})`;
  const rows = await tx
    .select()
    .from(item)
    .where(
      and(
        matchesFilter(filter),
        filter.active === undefined ? undefined : eq(item.active, filter.active),
        filter.incompleteBy && isIncomplete(tx, filter.incompleteBy),
        filter.afterCode === undefined ? undefined : gt(code, sql`lower(${filter.afterCode})`),
      ),
    )
    .orderBy(asc(code))
    .limit(filter.limit);
  return rows.map(itemRecord);
}

export async function countItemsByStatus(
  tx: AppDatabase,
  filter: ItemFilter,
): Promise<{ active: number; inactive: number }> {
  const rows = await tx
    .select({ active: item.active, items: count() })
    .from(item)
    .where(matchesFilter(filter))
    .groupBy(item.active);
  const itemsOf = (active: boolean) => rows.find((row) => row.active === active)?.items ?? 0;
  return { active: itemsOf(true), inactive: itemsOf(false) };
}

function matchesFilter({ search, itemClass }: ItemFilter): SQL | undefined {
  return and(
    search === undefined ? undefined : or(contains(item.code, search), contains(item.name, search)),
    itemClass === undefined ? undefined : eq(item.itemClass, itemClass),
  );
}

/** `%`, `_` and `\` in a search term match themselves. */
function contains(column: Parameters<typeof ilike>[0], term: string): SQL {
  return ilike(column, `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%`);
}

/**
 * The rule of `missingRequired` (`domain/required-attributes.ts`) as a condition, so that a page of
 * incomplete items is one statement. A test holds the two together.
 */
function isIncomplete(tx: AppDatabase, { attributes, classes }: ItemDefinitionTopics): SQL {
  const ownersByCode = new Map(attributes.map(({ code, appliesTo }) => [code, appliesTo]));
  const incompleteOfClass = classes.map(({ code: classCode, requiredAttributes }) => {
    const missing = requiredAttributes.map((code) =>
      lacksAttribute(tx, { code, owners: ownersByCode.get(code) ?? [] }),
    );
    // `and` drops an empty `or`, so a class that requires nothing would match all its items.
    return and(eq(item.itemClass, classCode), or(sql`false`, ...missing));
  });
  return or(sql`false`, ...incompleteOfClass) ?? sql`false`;
}

function lacksAttribute(
  tx: AppDatabase,
  { code, owners }: { code: string; owners: readonly ('item' | 'variant')[] },
): SQL | undefined {
  const lacksOnItem = not(hasCurrentValue(tx, code, isNull(attributeValue.variantId)));
  if (!owners.includes('variant')) {
    return lacksOnItem;
  }
  const ownValue = hasCurrentValue(tx, code, eq(attributeValue.variantId, itemVariant.id));
  const someVariantLacks = hasActiveVariant(tx, not(ownValue));
  return owners.includes('item')
    ? and(lacksOnItem, or(not(hasActiveVariant(tx)), someVariantLacks))
    : someVariantLacks;
}

function hasActiveVariant(tx: AppDatabase, condition?: SQL): SQL {
  return exists(
    tx
      .select({ id: itemVariant.id })
      .from(itemVariant)
      .where(and(eq(itemVariant.itemId, item.id), itemVariant.active, condition)),
  );
}

/** The newest row of the code decides, and a cleared one is no value. */
function hasCurrentValue(tx: AppDatabase, code: string, subject: SQL): SQL {
  const newest = tx
    .select({ cleared: attributeValue.cleared })
    .from(attributeValue)
    .where(and(eq(attributeValue.itemId, item.id), eq(attributeValue.attributeCode, code), subject))
    .orderBy(desc(attributeValue.subjectVersion))
    .limit(1)
    .as('newest');
  return exists(tx.select({ cleared: newest.cleared }).from(newest).where(not(newest.cleared)));
}
