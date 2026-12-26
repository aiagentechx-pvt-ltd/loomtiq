import { and, asc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { item, itemVariant } from './schema';

export interface ItemRecord {
  id: string;
  code: string;
  name: string;
  baseUnitId: string;
  baseDecimals: number;
  roundMode: string;
  itemClass: string | null;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface ItemVariantRecord {
  id: string;
  itemId: string;
  code: string;
  label: string;
  sku: string | null;
  gtin: string | null;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export function itemRecord(row: typeof item.$inferSelect): ItemRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    baseUnitId: row.baseUnitId,
    baseDecimals: row.baseDecimals,
    roundMode: row.roundMode,
    itemClass: row.itemClass,
    active: row.active,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function variantRecord(row: typeof itemVariant.$inferSelect): ItemVariantRecord {
  return {
    id: row.id,
    itemId: row.itemId,
    code: row.code,
    label: row.label,
    sku: row.sku,
    gtin: row.gtin,
    active: row.active,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

export async function findItem(tx: AppDatabase, id: string): Promise<ItemRecord | null> {
  const rows = await tx.select().from(item).where(eq(item.id, id)).limit(1);
  return rows[0] ? itemRecord(rows[0]) : null;
}

/**
 * The item, held until the transaction ends against a change of its class. Without the
 * lock, a new class and a new variant could each pass a check that they fail together.
 */
export async function findItemForShare(tx: AppDatabase, id: string): Promise<ItemRecord | null> {
  const rows = await tx.select().from(item).where(eq(item.id, id)).limit(1).for('share');
  return rows[0] ? itemRecord(rows[0]) : null;
}

export async function insertItem(
  tx: AppDatabase,
  input: {
    id: string;
    code: string;
    name: string;
    baseUnitId: string;
    baseDecimals: number;
    roundMode: string;
    itemClass?: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(item).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    code: input.code,
    name: input.name,
    baseUnitId: input.baseUnitId,
    baseDecimals: input.baseDecimals,
    roundMode: input.roundMode,
    itemClass: input.itemClass,
    active: true,
  });
}

export async function updateItem(
  tx: AppDatabase,
  options: {
    current: { id: string; version: number };
    input: { name: string; active: boolean; itemClass: string | null };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(item)
    .set({ ...options.input, ...stampUpdate(options.stamp) })
    .where(and(eq(item.id, options.current.id), eq(item.version, options.current.version)))
    .returning({ id: item.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function findVariant(tx: AppDatabase, id: string): Promise<ItemVariantRecord | null> {
  const rows = await tx.select().from(itemVariant).where(eq(itemVariant.id, id)).limit(1);
  return rows[0] ? variantRecord(rows[0]) : null;
}

/** Every variant of the items, active or not, by code within each item. */
export async function findVariantsByItemIds(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ItemVariantRecord[]> {
  const rows = await tx
    .select()
    .from(itemVariant)
    .where(inArray(itemVariant.itemId, [...itemIds]))
    .orderBy(asc(itemVariant.itemId), asc(itemVariant.code));
  return rows.map(variantRecord);
}

export async function findVariantsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ItemVariantRecord[]> {
  const rows = await tx
    .select()
    .from(itemVariant)
    .where(inArray(itemVariant.id, [...ids]));
  return rows.map(variantRecord);
}

export async function insertVariant(
  tx: AppDatabase,
  input: {
    id: string;
    itemId: string;
    code: string;
    label: string;
    sku: string | null;
    gtin: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(itemVariant).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    itemId: input.itemId,
    code: input.code,
    label: input.label,
    sku: input.sku,
    gtin: input.gtin,
    active: true,
  });
}

export async function updateVariant(
  tx: AppDatabase,
  options: {
    current: { id: string; version: number };
    input: { label: string; sku: string | null; gtin: string | null; active: boolean };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(itemVariant)
    .set({ ...options.input, ...stampUpdate(options.stamp) })
    .where(
      and(eq(itemVariant.id, options.current.id), eq(itemVariant.version, options.current.version)),
    )
    .returning({ id: itemVariant.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function findVariantByCode(
  tx: AppDatabase,
  itemId: string,
  code: string,
): Promise<ItemVariantRecord | null> {
  const rows = await tx
    .select()
    .from(itemVariant)
    .where(and(eq(itemVariant.itemId, itemId), sql`lower(${itemVariant.code}) = lower(${code})`))
    .limit(1);
  return rows[0] ? variantRecord(rows[0]) : null;
}

export async function findVariantByGtin(
  tx: AppDatabase,
  gtin: string,
  exceptId?: string,
): Promise<ItemVariantRecord | null> {
  const rows = await tx
    .select()
    .from(itemVariant)
    .where(
      and(
        eq(itemVariant.gtin, gtin),
        exceptId === undefined ? undefined : ne(itemVariant.id, exceptId),
      ),
    )
    .limit(1);
  return rows[0] ? variantRecord(rows[0]) : null;
}

export async function pageItems(
  tx: AppDatabase,
  filter: { afterId?: string; pageSize: number },
): Promise<ItemRecord[]> {
  const rows = await tx
    .select()
    .from(item)
    .where(filter.afterId === undefined ? undefined : gt(item.id, filter.afterId))
    .orderBy(asc(item.id))
    .limit(filter.pageSize);
  return rows.map(itemRecord);
}

export async function pageVariants(
  tx: AppDatabase,
  filter: { afterId?: string; pageSize: number },
): Promise<ItemVariantRecord[]> {
  const rows = await tx
    .select()
    .from(itemVariant)
    .where(filter.afterId === undefined ? undefined : gt(itemVariant.id, filter.afterId))
    .orderBy(asc(itemVariant.id))
    .limit(filter.pageSize);
  return rows.map(variantRecord);
}

export async function findItemsByIds(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ItemRecord[]> {
  const rows = await tx
    .select()
    .from(item)
    .where(inArray(item.id, [...ids]));
  return rows.map(itemRecord);
}

/** Codes match ignoring case, like the unique index on lower(code). */
export async function findItemsByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<ItemRecord[]> {
  const rows = await tx
    .select()
    .from(item)
    .where(
      inArray(
        sql`lower(${item.code})`,
        codes.map((code) => code.toLowerCase()),
      ),
    );
  return rows.map(itemRecord);
}
