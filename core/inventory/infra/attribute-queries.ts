import { desc, eq, inArray } from 'drizzle-orm';
import {
  stockAttributeSchema,
  stockAttributeSources,
  type StockAttribute,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { attributeValue } from './attribute-value-schema';

const MEASURED: (typeof stockAttributeSources)[number] = 'measured';

export interface StoredAttributeValue {
  attributeCode: string;
  valueType: string;
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
  source: string;
}

function valueIn<Value>(value: Value | null, row: StoredAttributeValue): Value {
  if (value === null) {
    throw new Error(
      `Attribute ${row.attributeCode} is stored as ${row.valueType} but its value column is empty.`,
    );
  }
  return value;
}

/** Decimals as plain strings with their unit, dates as `YYYY-MM-DD`, booleans as "true" or "false". */
export function toStockAttribute(row: StoredAttributeValue): StockAttribute {
  const base = { code: row.attributeCode, source: row.source };
  switch (row.valueType) {
    case 'decimal':
      return stockAttributeSchema.parse({
        ...base,
        value: plainString(parseDecimal(valueIn(row.valueDecimal, row))),
        unit: valueIn(row.valueUnit, row),
      });
    case 'date':
      return stockAttributeSchema.parse({ ...base, value: valueIn(row.valueDate, row) });
    case 'boolean':
      return stockAttributeSchema.parse({ ...base, value: String(valueIn(row.valueBool, row)) });
    default:
      return stockAttributeSchema.parse({ ...base, value: valueIn(row.valueText, row) });
  }
}

type SubjectColumn = typeof attributeValue.lotId | typeof attributeValue.handlingUnitId;

/**
 * One statement for every subject asked. Values are append-only, so the newest row per
 * subject and code is the current one; the result lists each subject's codes in order.
 */
async function currentAttributesOf(
  tx: AppDatabase,
  subjectColumn: SubjectColumn,
  subjectIds: readonly string[],
): Promise<Map<string, StockAttribute[]>> {
  const current = new Map<string, StockAttribute[]>();
  if (subjectIds.length === 0) {
    return current;
  }
  const rows = await tx
    .selectDistinctOn([subjectColumn, attributeValue.attributeCode], {
      subjectId: subjectColumn,
      attributeCode: attributeValue.attributeCode,
      valueType: attributeValue.valueType,
      valueText: attributeValue.valueText,
      valueDecimal: attributeValue.valueDecimal,
      valueUnit: attributeValue.valueUnit,
      valueDate: attributeValue.valueDate,
      valueBool: attributeValue.valueBool,
      source: attributeValue.source,
    })
    .from(attributeValue)
    .where(inArray(subjectColumn, [...subjectIds]))
    // ADR-0028 D2: where both sources exist the measured value wins, else the newest row.
    .orderBy(
      subjectColumn,
      attributeValue.attributeCode,
      desc(eq(attributeValue.source, MEASURED)),
      desc(attributeValue.createdAt),
      desc(attributeValue.id),
    );
  for (const row of rows) {
    if (row.subjectId === null) {
      throw new Error(`Attribute ${row.attributeCode} was read without a lot or handling unit.`);
    }
    current.set(row.subjectId, [...(current.get(row.subjectId) ?? []), toStockAttribute(row)]);
  }
  return current;
}

/** The current attributes of each lot, by lot id; a lot with none has no entry. One query. */
export function currentAttributesOfLots(
  tx: AppDatabase,
  lotIds: readonly string[],
): Promise<Map<string, StockAttribute[]>> {
  return currentAttributesOf(tx, attributeValue.lotId, lotIds);
}

/** The current attributes of each handling unit, by unit id; a unit with none has no entry. One query. */
export function currentAttributesOfHandlingUnits(
  tx: AppDatabase,
  handlingUnitIds: readonly string[],
): Promise<Map<string, StockAttribute[]>> {
  return currentAttributesOf(tx, attributeValue.handlingUnitId, handlingUnitIds);
}
