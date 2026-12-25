import { desc, inArray } from 'drizzle-orm';
import {
  attributeValueSchema,
  type AttributeValue,
  type itemAttributeValueTypes,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { attributeValue } from './schema';

/** The item, or one of its variants, that a value belongs to. */
export interface AttributeSubject {
  itemId: string;
  /** Null for the item's own value. */
  variantId: string | null;
}

/** One row to add. The database checks that the value columns fit the type, or are empty when cleared. */
export interface AttributeValueToAppend extends AttributeSubject {
  attributeCode: string;
  /** The version of the item, or of the variant, that this save produced. */
  subjectVersion: number;
  valueType: (typeof itemAttributeValueTypes)[number];
  cleared: boolean;
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
  reason: string | null;
}

export interface CurrentAttributeValue extends AttributeSubject {
  attribute: AttributeValue;
}

/** Adds every value in one statement. Nothing is updated or deleted: a change is a new row. */
export async function appendAttributeValues(
  tx: AppDatabase,
  stamp: WriteStamp,
  rows: readonly AttributeValueToAppend[],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await tx
    .insert(attributeValue)
    .values(
      rows.map((row) => ({ ...row, id: uuidv7(), ...stampInsert({ ...stamp, version: 1 }) })),
    );
}

/**
 * The current values of the items and of all their variants, in one statement. The newest row per
 * subject and code is the current one, and a cleared one is left out.
 */
export async function findCurrentValues(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<CurrentAttributeValue[]> {
  if (itemIds.length === 0) {
    return [];
  }
  const newestRows = await tx
    .selectDistinctOn([
      attributeValue.itemId,
      attributeValue.variantId,
      attributeValue.attributeCode,
    ])
    .from(attributeValue)
    .where(inArray(attributeValue.itemId, [...itemIds]))
    .orderBy(
      attributeValue.itemId,
      attributeValue.variantId,
      attributeValue.attributeCode,
      desc(attributeValue.subjectVersion),
    );
  return newestRows
    .filter((row) => !row.cleared)
    .map((row) => ({
      itemId: row.itemId,
      variantId: row.variantId,
      attribute: toAttributeValue(row),
    }));
}

function toAttributeValue(row: typeof attributeValue.$inferSelect): AttributeValue {
  return attributeValueSchema.parse({
    code: row.attributeCode,
    valueType: row.valueType,
    value: storedValue(row),
    unit: row.valueUnit,
    from: row.variantId === null ? 'item' : 'variant',
  });
}

function storedValue(row: typeof attributeValue.$inferSelect): string | boolean | null {
  if (row.valueDecimal !== null) {
    return plainString(parseDecimal(row.valueDecimal));
  }
  return row.valueText ?? row.valueDate ?? row.valueBool;
}
