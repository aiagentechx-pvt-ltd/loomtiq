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

function itemRecord(row: typeof item.$inferSelect): ItemRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    baseUnitId: row.baseUnitId,
    baseDecimals: row.baseDecimals,
    roundMode: row.roundMode,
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

export async function insertItem(
  tx: AppDatabase,
  input: {
    id: string;
    code: string;
    name: string;
    baseUnitId: string;
    baseDecimals: number;
    roundMode: string;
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
    active: true,
  });
}

export async function updateItem(
  tx: AppDatabase,
  options: {
    current: { id: string; version: number };
    input: { name: string; active: boolean };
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
