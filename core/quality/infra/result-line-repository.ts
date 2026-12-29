import { and, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  characteristicResult,
  defectRecord,
  inspection,
  inspectionUnit,
  resultVoid,
} from './schema';

type StampedColumn =
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id';

export type NewMeasurement = Omit<typeof characteristicResult.$inferInsert, StampedColumn> & {
  id: string;
};
export type NewDefect = Omit<typeof defectRecord.$inferInsert, StampedColumn> & { id: string };

/** The voided line is a measurement or a defect; the column that names it follows the kind. */
export interface NewVoid {
  readonly id: string;
  readonly branchId: string;
  readonly lineKind: 'characteristic_result' | 'defect';
  readonly lineId: string;
  readonly reason: string;
  readonly voidedByName: string;
}

export interface UnitToCapture {
  readonly id: string;
  readonly label: string;
  readonly branchId: string;
  readonly state: string;
  readonly version: number;
  readonly inspectionId: string;
  readonly requestId: string;
  readonly stockKeyId: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

/**
 * Locks the unit row until the transaction ends, so two captures on one unit run one after the
 * other. The lock lets other transactions refer to the unit: a unit that fails adds sample rows for
 * other units, and with a full lock two of them could each wait for the other.
 */
export async function lockUnitToCapture(
  tx: AppDatabase,
  unitId: string,
): Promise<UnitToCapture | null> {
  const [found] = await tx
    .select({
      id: inspectionUnit.id,
      label: inspectionUnit.label,
      branchId: inspectionUnit.branchId,
      state: inspectionUnit.state,
      version: inspectionUnit.version,
      inspectionId: inspectionUnit.inspectionId,
      requestId: inspectionUnit.requestId,
      stockKeyId: inspectionUnit.stockKeyId,
      quantityValue: inspectionUnit.quantityValue,
      quantityUnit: inspectionUnit.quantityUnit,
    })
    .from(inspectionUnit)
    .where(eq(inspectionUnit.id, unitId))
    .limit(1)
    .for('no key update');
  return found ?? null;
}

export async function findInspectionToCapture(
  tx: AppDatabase,
  inspectionId: string,
): Promise<{ state: string; standardCode: string; samplingSnapshot: string | null } | null> {
  const [found] = await tx
    .select({
      state: inspection.state,
      standardCode: inspection.standardCode,
      samplingSnapshot: inspection.samplingSnapshot,
    })
    .from(inspection)
    .where(eq(inspection.id, inspectionId))
    .limit(1);
  return found ?? null;
}

/** The characteristics the unit has a measurement for that is not voided. */
export async function findCurrentCharacteristicCodes(
  tx: AppDatabase,
  unitId: string,
): Promise<readonly string[]> {
  const rows = await tx
    .select({ code: characteristicResult.characteristicCode })
    .from(characteristicResult)
    .leftJoin(resultVoid, eq(resultVoid.characteristicResultId, characteristicResult.id))
    .where(and(eq(characteristicResult.unitId, unitId), isNull(resultVoid.id)));
  return rows.map((row) => row.code);
}

/** Whether the unit has any line, voided or not. */
export async function unitHasLines(tx: AppDatabase, unitId: string): Promise<boolean> {
  const [measurement] = await tx
    .select({ id: characteristicResult.id })
    .from(characteristicResult)
    .where(eq(characteristicResult.unitId, unitId))
    .limit(1);
  const [defect] = await tx
    .select({ id: defectRecord.id })
    .from(defectRecord)
    .where(eq(defectRecord.unitId, unitId))
    .limit(1);
  return measurement !== undefined || defect !== undefined;
}

/** The line, when it belongs to the unit, and whether a void row names it; null for any other line. */
export async function findLineOfUnit(
  tx: AppDatabase,
  line: { unitId: string; lineKind: NewVoid['lineKind']; lineId: string },
): Promise<{ voided: boolean } | null> {
  const [found] =
    line.lineKind === 'defect'
      ? await tx
          .select({ voidId: resultVoid.id })
          .from(defectRecord)
          .leftJoin(resultVoid, eq(resultVoid.defectRecordId, defectRecord.id))
          .where(and(eq(defectRecord.id, line.lineId), eq(defectRecord.unitId, line.unitId)))
          .limit(1)
      : await tx
          .select({ voidId: resultVoid.id })
          .from(characteristicResult)
          .leftJoin(resultVoid, eq(resultVoid.characteristicResultId, characteristicResult.id))
          .where(
            and(
              eq(characteristicResult.id, line.lineId),
              eq(characteristicResult.unitId, line.unitId),
            ),
          )
          .limit(1);
  return found ? { voided: found.voidId !== null } : null;
}

/** Append-only inserts: a correction is a void row, so nothing here updates or deletes. */
export async function insertMeasurement(
  tx: AppDatabase,
  stamp: WriteStamp,
  line: NewMeasurement,
): Promise<void> {
  await tx.insert(characteristicResult).values({ ...line, ...stampInsert(stamp) });
}

export async function insertDefect(
  tx: AppDatabase,
  stamp: WriteStamp,
  line: NewDefect,
): Promise<void> {
  await tx.insert(defectRecord).values({ ...line, ...stampInsert(stamp) });
}

export async function insertVoid(
  tx: AppDatabase,
  stamp: WriteStamp,
  { lineKind, lineId, ...row }: NewVoid,
): Promise<void> {
  const target =
    lineKind === 'defect' ? { defectRecordId: lineId } : { characteristicResultId: lineId };
  await tx.insert(resultVoid).values({ ...row, ...target, ...stampInsert(stamp) });
}
