import { and, asc, count, eq, inArray, isNull, ne, notExists, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceiptUnit, expectedReceiptUnitAttribute } from './declared-package-schema';
import { expectedReceiptLineProgress } from './line-progress-schema';
import { confirmedReceiptsOf } from './open-line-queries';
import { LINE_STILL_EXPECTED } from './read-stage-queries';
import { goodsReceiptPallet, goodsReceiptReceivedUnit } from './received-unit-schema';
import { expectedReceipt, expectedReceiptLine, goodsReceipt, purchaseOrderLine } from './schema';

type SupplierAttributeRow = typeof expectedReceiptUnitAttribute.$inferSelect;

/** A declared package as a scan needs it: where it belongs and what the unit takes from it. */
export interface DeclaredPackageForScan {
  id: string;
  expectedReceiptId: string;
  packageCode: string;
  label: string;
  typeKey: string;
  quantityValue: string;
  quantityUnit: string;
}

/** Where an earlier scan of a package went: its pallet, and the receipt's number once confirmed. */
export interface EarlierReceiptOfPackage {
  palletCode: string;
  receiptNumber: string | null;
}

/** The declared package with this id, or null when none is visible to the caller. */
export async function findDeclaredPackageForScan(
  tx: AppDatabase,
  packageId: string,
): Promise<DeclaredPackageForScan | null> {
  const [row] = await tx
    .select({
      id: expectedReceiptUnit.id,
      expectedReceiptId: expectedReceiptUnit.expectedReceiptId,
      packageCode: expectedReceiptUnit.packageCode,
      label: expectedReceiptUnit.label,
      typeKey: expectedReceiptUnit.typeKey,
      quantityValue: expectedReceiptUnit.quantityValue,
      quantityUnit: expectedReceiptUnit.quantityUnit,
    })
    .from(expectedReceiptUnit)
    .where(eq(expectedReceiptUnit.id, packageId));
  return row ?? null;
}

/** The item of the order line a declared package belongs to, or null when none is visible to the caller. */
export async function findItemIdOfDeclaredPackage(
  tx: AppDatabase,
  packageId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ itemId: purchaseOrderLine.itemId })
    .from(expectedReceiptUnit)
    .innerJoin(
      expectedReceiptLine,
      eq(expectedReceiptLine.id, expectedReceiptUnit.expectedReceiptLineId),
    )
    .innerJoin(purchaseOrderLine, eq(purchaseOrderLine.id, expectedReceiptLine.purchaseOrderLineId))
    .where(eq(expectedReceiptUnit.id, packageId));
  return row?.itemId ?? null;
}

/** The values the supplier declared for one package. */
export async function findSupplierAttributesOfPackage(
  tx: AppDatabase,
  packageId: string,
): Promise<SupplierAttributeRow[]> {
  return tx
    .select()
    .from(expectedReceiptUnitAttribute)
    .where(eq(expectedReceiptUnitAttribute.expectedReceiptUnitId, packageId))
    .orderBy(asc(expectedReceiptUnitAttribute.id));
}

/** The expected receipt of the package that carries this code, or null when no package does. */
export async function findExpectedReceiptOfPackageCode(
  tx: AppDatabase,
  packageCode: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ expectedReceiptId: expectedReceiptUnit.expectedReceiptId })
    .from(expectedReceiptUnit)
    .where(eq(expectedReceiptUnit.packageCode, packageCode));
  return row?.expectedReceiptId ?? null;
}

/**
 * The unit that any goods receipt of this expected receipt, other than a discarded one, holds for
 * this package, or null when the package has not been received: one statement.
 */
export async function findEarlierReceiptOfPackage(
  tx: AppDatabase,
  expectedReceiptId: string,
  packageId: string,
): Promise<EarlierReceiptOfPackage | null> {
  const [row] = await tx
    .select({ palletCode: goodsReceiptPallet.code, receiptNumber: goodsReceipt.number })
    .from(goodsReceiptReceivedUnit)
    .innerJoin(
      goodsReceiptPallet,
      eq(goodsReceiptPallet.id, goodsReceiptReceivedUnit.goodsReceiptPalletId),
    )
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptReceivedUnit.goodsReceiptId))
    .where(
      and(
        eq(goodsReceiptReceivedUnit.expectedReceiptUnitId, packageId),
        eq(goodsReceipt.expectedReceiptId, expectedReceiptId),
        ne(goodsReceipt.status, 'discarded'),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The units of the package on goods receipts with this condition (inside a subquery). */
function unitsOfPackage(tx: AppDatabase, condition: SQL) {
  return tx
    .select({ id: goodsReceiptReceivedUnit.id })
    .from(goodsReceiptReceivedUnit)
    .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptReceivedUnit.goodsReceiptId))
    .where(
      and(
        eq(goodsReceiptReceivedUnit.expectedReceiptUnitId, expectedReceiptUnit.id),
        eq(goodsReceipt.expectedReceiptId, expectedReceiptUnit.expectedReceiptId),
        condition,
      ),
    );
}

/**
 * The packages of these expected receipts that can still come: not received yet, and on a line that
 * still expects something. A line counted without scanning keeps all its packages until nothing is
 * expected on it, so the quantity decides, not the number of packages. A voided receipt and one
 * confirmed before the progress of its lines was kept expect none.
 */
export function findPackagesStillExpected(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<{ id: string; expectedReceiptId: string; label: string }[]> {
  if (expectedReceiptIds.length === 0) {
    return Promise.resolve([]);
  }
  return tx
    .select({
      id: expectedReceiptUnit.id,
      expectedReceiptId: expectedReceiptUnit.expectedReceiptId,
      label: expectedReceiptUnit.label,
    })
    .from(expectedReceiptUnit)
    .innerJoin(expectedReceipt, eq(expectedReceipt.id, expectedReceiptUnit.expectedReceiptId))
    .leftJoin(
      expectedReceiptLineProgress,
      eq(
        expectedReceiptLineProgress.expectedReceiptLineId,
        expectedReceiptUnit.expectedReceiptLineId,
      ),
    )
    .where(
      and(
        inArray(expectedReceiptUnit.expectedReceiptId, [...expectedReceiptIds]),
        ne(expectedReceipt.status, 'voided'),
        or(
          LINE_STILL_EXPECTED,
          and(isNull(expectedReceiptLineProgress.id), notExists(confirmedReceiptsOf(tx))),
        ),
        notExists(unitsOfPackage(tx, ne(goodsReceipt.status, 'discarded'))),
      ),
    )
    .orderBy(asc(expectedReceiptUnit.id));
}

/**
 * How many packages the rest of each expected receipt has: on a line that still expects something, and
 * not received by a confirmed part. Those scanned on the open draft of the next part count until it is
 * confirmed, as the packages of a first part do; `findPackagesStillExpected` leaves those out. An
 * expected receipt without a rest is left out.
 */
export async function countPackagesOfRest(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const rows = await tx
    .select({ id: expectedReceiptUnit.expectedReceiptId, packages: count() })
    .from(expectedReceiptUnit)
    .innerJoin(
      expectedReceiptLineProgress,
      eq(
        expectedReceiptLineProgress.expectedReceiptLineId,
        expectedReceiptUnit.expectedReceiptLineId,
      ),
    )
    .where(
      and(
        inArray(expectedReceiptUnit.expectedReceiptId, [...expectedReceiptIds]),
        LINE_STILL_EXPECTED,
        notExists(unitsOfPackage(tx, eq(goodsReceipt.status, 'confirmed'))),
      ),
    )
    .groupBy(expectedReceiptUnit.expectedReceiptId);
  return new Map(rows.map((row) => [row.id, row.packages]));
}
