import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type { packageWeightResults } from '@loomtiq/contracts';
import { expectedReceiptUnit, goodsReceiptPackageWeight } from './declared-package-schema';

/** A declared package as weighing needs it: where it belongs and what it declares. */
export interface DeclaredPackageForWeighing {
  id: string;
  expectedReceiptId: string;
  label: string;
  grossWeight: { value: string; unit: string } | null;
}

export interface NewPackageWeight {
  goodsReceipt: { id: string; branchId: string };
  expectedReceiptUnitId: string;
  grossWeight: { value: string; unit: string };
  declaredGrossWeight: { value: string; unit: string } | null;
  /** Null when the result is not checked. */
  tolerance: { overPercent: string; underPercent: string } | null;
  result: (typeof packageWeightResults)[number];
  reasonCode: string | null;
  by: { id: string; name: string };
  stamp: WriteStamp;
}

/** The declared package with this id, or null when none is visible to the caller. */
export async function findDeclaredPackageForWeighing(
  tx: AppDatabase,
  packageId: string,
): Promise<DeclaredPackageForWeighing | null> {
  const [row] = await tx
    .select({
      id: expectedReceiptUnit.id,
      expectedReceiptId: expectedReceiptUnit.expectedReceiptId,
      label: expectedReceiptUnit.label,
      grossWeightValue: expectedReceiptUnit.grossWeightValue,
      grossWeightUnit: expectedReceiptUnit.grossWeightUnit,
    })
    .from(expectedReceiptUnit)
    .where(eq(expectedReceiptUnit.id, packageId));
  if (!row) {
    return null;
  }
  const { grossWeightValue, grossWeightUnit } = row;
  return {
    id: row.id,
    expectedReceiptId: row.expectedReceiptId,
    label: row.label,
    grossWeight:
      grossWeightValue === null || grossWeightUnit === null
        ? null
        : { value: grossWeightValue, unit: grossWeightUnit },
  };
}

/** Adds one weighing row; earlier rows of the package stay as they are. */
export async function insertPackageWeight(
  tx: AppDatabase,
  weight: NewPackageWeight,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptPackageWeight).values({
    ...stampInsert({ ...weight.stamp, version: 1 }),
    id,
    branchId: weight.goodsReceipt.branchId,
    goodsReceiptId: weight.goodsReceipt.id,
    expectedReceiptUnitId: weight.expectedReceiptUnitId,
    grossWeightValue: weight.grossWeight.value,
    grossWeightUnit: weight.grossWeight.unit,
    declaredGrossWeightValue: weight.declaredGrossWeight?.value ?? null,
    declaredGrossWeightUnit: weight.declaredGrossWeight?.unit ?? null,
    overPercent: weight.tolerance?.overPercent ?? null,
    underPercent: weight.tolerance?.underPercent ?? null,
    result: weight.result,
    reasonCode: weight.reasonCode,
    weighedAt: weight.stamp.at,
    weighedById: weight.by.id,
    weighedByName: weight.by.name,
  });
  return id;
}
