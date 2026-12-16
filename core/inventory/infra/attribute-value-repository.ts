import { stockAttributeSources } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { attributeValueTypes } from '../domain/tracking-pack';
import { attributeValue } from './attribute-value-schema';

/** One attribute value to append. The database checks the subject and the value columns. */
export interface AttributeValueToAppend {
  lotId: string | null;
  handlingUnitId: string | null;
  attributeCode: string;
  valueType: (typeof attributeValueTypes)[number];
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
  source: (typeof stockAttributeSources)[number];
  reasonCode: string | null;
}

/** Inserts every attribute value in one statement. The ids are in the same order as `rows`. */
export async function appendAttributeValues(
  tx: AppDatabase,
  stamp: WriteStamp,
  rows: readonly AttributeValueToAppend[],
): Promise<readonly string[]> {
  if (rows.length === 0) {
    return [];
  }
  const pending = rows.map((row) => ({ id: uuidv7(), row }));
  await tx.insert(attributeValue).values(
    pending.map(({ id, row }) => ({
      id,
      ...stampInsert(stamp),
      lotId: row.lotId,
      handlingUnitId: row.handlingUnitId,
      attributeCode: row.attributeCode,
      valueType: row.valueType,
      valueText: row.valueText,
      valueDecimal: row.valueDecimal,
      valueUnit: row.valueUnit,
      valueDate: row.valueDate,
      valueBool: row.valueBool,
      source: row.source,
      reasonCode: row.reasonCode,
    })),
  );
  return pending.map(({ id }) => id);
}
