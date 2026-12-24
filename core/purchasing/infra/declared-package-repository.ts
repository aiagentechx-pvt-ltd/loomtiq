import { eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { expectedReceiptUnit, expectedReceiptUnitAttribute } from './declared-package-schema';
import { expectedReceiptLine, purchaseOrderLine } from './schema';

/** PostgreSQL takes at most 65,535 parameters in one statement; a package row uses 20 of them. */
const MAX_ROWS_PER_INSERT = 1000;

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

/** One declared package per package code in a tenant. */
export const DECLARED_PACKAGE_CODE_INDEX = 'expected_receipt_unit_package_code_uidx';

async function insertInChunks<Row>(
  rows: readonly Row[],
  insertChunk: (chunk: Row[]) => Promise<unknown>,
): Promise<void> {
  for (let start = 0; start < rows.length; start += MAX_ROWS_PER_INSERT) {
    await insertChunk(rows.slice(start, start + MAX_ROWS_PER_INSERT));
  }
}

/** Writes all the packages, then all their attributes, in chunks of `MAX_ROWS_PER_INSERT` rows. */
export async function insertDeclaredPackages(
  tx: AppDatabase,
  input: {
    packages: readonly NewDeclaredPackage[];
    attributes: readonly NewDeclaredPackageAttribute[];
    stamp: WriteStamp;
  },
): Promise<void> {
  const stamp = stampInsert({ ...input.stamp, version: 1 });
  await insertInChunks(input.packages, (chunk) =>
    tx.insert(expectedReceiptUnit).values(chunk.map((row) => ({ ...stamp, ...row }))),
  );
  await insertInChunks(input.attributes, (chunk) =>
    tx
      .insert(expectedReceiptUnitAttribute)
      .values(chunk.map((row) => ({ ...stamp, ...row, source: 'supplier' }))),
  );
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

/** What a label shows of these packages, with each one's item, in one query. Packages outside the caller's scope are absent. */
export function findDeclaredPackageSubjects(tx: AppDatabase, packageIds: readonly string[]) {
  if (packageIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({
      id: expectedReceiptUnit.id,
      branchId: expectedReceiptUnit.branchId,
      packageCode: expectedReceiptUnit.packageCode,
      typeKey: expectedReceiptUnit.typeKey,
      label: expectedReceiptUnit.label,
      lotCode: expectedReceiptUnit.lotCode,
      quantityValue: expectedReceiptUnit.quantityValue,
      quantityUnit: expectedReceiptUnit.quantityUnit,
      itemId: purchaseOrderLine.itemId,
    })
    .from(expectedReceiptUnit)
    .innerJoin(
      expectedReceiptLine,
      eq(expectedReceiptLine.id, expectedReceiptUnit.expectedReceiptLineId),
    )
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.id, expectedReceiptLine.purchaseOrderLineId))
    .where(inArray(expectedReceiptUnit.id, [...packageIds]));
}
