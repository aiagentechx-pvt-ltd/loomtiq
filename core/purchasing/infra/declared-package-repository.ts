import { eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { expectedReceiptUnit, expectedReceiptUnitAttribute } from './declared-package-schema';

type PackageRow = typeof expectedReceiptUnit.$inferSelect;
type AttributeRow = typeof expectedReceiptUnitAttribute.$inferSelect;

/** Where a package sits: its branch, expected receipt and line. */
export interface NewDeclaredPackage {
  id: string;
  branchId: string;
  expectedReceiptId: string;
  expectedReceiptLineId: string;
  /** Made by loomtiq from a number series; never typed by a user or read from the supplier's file. */
  packageCode: string;
  /** The supplier's own package number. */
  label: string;
  typeKey: string;
  lotCode: string | null;
  quantityValue: string;
  quantityUnit: string;
  netWeightValue: string | null;
  netWeightUnit: string | null;
  grossWeightValue: string | null;
  grossWeightUnit: string | null;
}

/** Exactly one of the value columns is set; `valueUnit` goes with `valueDecimal` only. */
export interface NewDeclaredPackageAttribute {
  id: string;
  branchId: string;
  expectedReceiptUnitId: string;
  attributeCode: string;
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
}

/** Writes all the packages in one insert and all their attributes in another. */
export async function insertDeclaredPackages(
  tx: AppDatabase,
  input: {
    packages: readonly NewDeclaredPackage[];
    attributes: readonly NewDeclaredPackageAttribute[];
    stamp: WriteStamp;
  },
): Promise<void> {
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  if (input.packages.length > 0) {
    await tx
      .insert(expectedReceiptUnit)
      .values(input.packages.map((row) => ({ ...stamp, ...row })));
  }
  if (input.attributes.length > 0) {
    await tx
      .insert(expectedReceiptUnitAttribute)
      .values(input.attributes.map((row) => ({ ...stamp, ...row, source: 'supplier' })));
  }
}

/** The packages and attributes of these expected receipts that the caller's scope shows, in one query each. */
export async function findDeclaredPackages(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<{ packages: PackageRow[]; attributes: AttributeRow[] }> {
  if (expectedReceiptIds.length === 0) {
    return { packages: [], attributes: [] };
  }
  const receiptIds = [...expectedReceiptIds];
  const packages = await tx
    .select()
    .from(expectedReceiptUnit)
    .where(inArray(expectedReceiptUnit.expectedReceiptId, receiptIds));
  const attributes = await tx
    .select({ attribute: expectedReceiptUnitAttribute })
    .from(expectedReceiptUnitAttribute)
    .innerJoin(
      expectedReceiptUnit,
      eq(expectedReceiptUnit.id, expectedReceiptUnitAttribute.expectedReceiptUnitId),
    )
    .where(inArray(expectedReceiptUnit.expectedReceiptId, receiptIds));
  return { packages, attributes: attributes.map((row) => row.attribute) };
}

/** The supplier's package numbers of these packages, whichever expected receipt they are on. */
export async function findDeclaredPackageLabels(
  tx: AppDatabase,
  packageIds: readonly string[],
): Promise<string[]> {
  if (packageIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ label: expectedReceiptUnit.label })
    .from(expectedReceiptUnit)
    .where(inArray(expectedReceiptUnit.id, [...packageIds]));
  return rows.map(({ label }) => label);
}
