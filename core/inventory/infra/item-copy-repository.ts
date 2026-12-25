import { eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { ItemData, ItemVariantData } from '@loomtiq/contracts';
import { itemCopy, itemVariantCopy } from './schema';

export interface ItemCopyRecord {
  id: string;
  code: string;
  name: string;
  baseUnitId: string;
  baseDecimals: number;
  roundMode: string;
  /** The pack's code of the item's class. Null: no class, or not saved since the column was added. */
  itemClass: string | null;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface ItemVariantCopyRecord {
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

export async function findItemCopy(tx: AppDatabase, id: string): Promise<ItemCopyRecord | null> {
  const rows = await tx.select().from(itemCopy).where(eq(itemCopy.id, id)).limit(1);
  return rows[0] ? itemCopyRecord(rows[0]) : null;
}

/** Item copies for the given ids; missing ids are absent from the map. */
export async function findItemCopies(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, ItemCopyRecord>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(itemCopy)
    .where(inArray(itemCopy.id, [...ids]));
  return new Map(rows.map((row) => [row.id, itemCopyRecord(row)]));
}

export async function findItemVariantCopy(
  tx: AppDatabase,
  id: string,
): Promise<ItemVariantCopyRecord | null> {
  const rows = await tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.id, id)).limit(1);
  return rows[0] ? variantCopyRecord(rows[0]) : null;
}

/** Variant copies for the given ids; missing ids are absent from the map. */
export async function findItemVariantCopies(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, ItemVariantCopyRecord>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(itemVariantCopy)
    .where(inArray(itemVariantCopy.id, [...ids]));
  return new Map(rows.map((row) => [row.id, variantCopyRecord(row)]));
}

export async function upsertItemCopies(
  tx: AppDatabase,
  tenantId: string,
  items: readonly ItemData[],
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  await tx
    .insert(itemCopy)
    .values(
      items.map((row) => ({
        id: row.id,
        tenantId,
        code: row.code,
        name: row.name,
        baseUnitId: row.baseUnitId,
        baseDecimals: row.baseDecimals,
        roundMode: row.roundMode,
        itemClass: row.itemClass,
        active: row.active,
        version: row.version,
        createdAt: new Date(row.createdAt),
        createdBy: row.createdBy,
        updatedAt: new Date(row.updatedAt),
        updatedBy: row.updatedBy,
      })),
    )
    .onConflictDoUpdate({
      target: itemCopy.id,
      set: {
        code: sql`excluded.code`,
        name: sql`excluded.name`,
        baseUnitId: sql`excluded.base_unit_id`,
        baseDecimals: sql`excluded.base_decimals`,
        roundMode: sql`excluded.round_mode`,
        itemClass: sql`excluded.item_class`,
        active: sql`excluded.active`,
        version: sql`excluded.version`,
        createdAt: sql`excluded.created_at`,
        createdBy: sql`excluded.created_by`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
      },
      setWhere: sql`${itemCopy.version} < excluded.version`,
    });
}

export async function upsertItemVariantCopies(
  tx: AppDatabase,
  tenantId: string,
  variants: readonly ItemVariantData[],
): Promise<void> {
  if (variants.length === 0) {
    return;
  }
  await tx
    .insert(itemVariantCopy)
    .values(
      variants.map((row) => ({
        id: row.id,
        tenantId,
        itemId: row.itemId,
        code: row.code,
        label: row.label,
        sku: row.sku,
        gtin: row.gtin,
        active: row.active,
        version: row.version,
        createdAt: new Date(row.createdAt),
        createdBy: row.createdBy,
        updatedAt: new Date(row.updatedAt),
        updatedBy: row.updatedBy,
      })),
    )
    .onConflictDoUpdate({
      target: itemVariantCopy.id,
      set: {
        itemId: sql`excluded.item_id`,
        code: sql`excluded.code`,
        label: sql`excluded.label`,
        sku: sql`excluded.sku`,
        gtin: sql`excluded.gtin`,
        active: sql`excluded.active`,
        version: sql`excluded.version`,
        createdAt: sql`excluded.created_at`,
        createdBy: sql`excluded.created_by`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
      },
      setWhere: sql`${itemVariantCopy.version} < excluded.version`,
    });
}

function itemCopyRecord(row: typeof itemCopy.$inferSelect): ItemCopyRecord {
  const {
    id,
    code,
    name,
    baseUnitId,
    baseDecimals,
    roundMode,
    itemClass,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  } = row;
  return {
    id,
    code,
    name,
    baseUnitId,
    baseDecimals,
    roundMode,
    itemClass,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  };
}

function variantCopyRecord(row: typeof itemVariantCopy.$inferSelect): ItemVariantCopyRecord {
  const {
    id,
    itemId,
    code,
    label,
    sku,
    gtin,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  } = row;
  return {
    id,
    itemId,
    code,
    label,
    sku,
    gtin,
    active,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  };
}
