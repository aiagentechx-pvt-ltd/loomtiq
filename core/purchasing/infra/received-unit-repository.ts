import { and, count, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  goodsReceiptPallet,
  goodsReceiptPalletClosure,
  goodsReceiptReceivedUnit,
  goodsReceiptReceivedUnitAttribute,
} from './received-unit-schema';

type ReceivedUnitRow = typeof goodsReceiptReceivedUnit.$inferSelect;

interface Actor {
  id: string;
  name: string;
}

export interface NewPallet {
  goodsReceipt: { id: string; branchId: string };
  code: string;
  typeKey: string;
  by: Actor;
  stamp: WriteStamp;
}

/** Exactly one of the value columns is set; `valueUnit` goes with `valueDecimal` only. */
export interface NewReceivedUnitAttribute {
  attributeCode: string;
  valueText: string | null;
  valueDecimal: string | null;
  valueUnit: string | null;
  valueDate: string | null;
  valueBool: boolean | null;
}

export interface NewReceivedUnit {
  goodsReceipt: { id: string; branchId: string };
  expectedReceiptUnitId: string;
  goodsReceiptPalletId: string;
  code: string;
  typeKey: string;
  quantity: { value: string; unit: string };
  attributes: readonly NewReceivedUnitAttribute[];
  by: Actor;
  stamp: WriteStamp;
}

export interface NewPalletClosure {
  pallet: { id: string; branchId: string };
  by: Actor;
  stamp: WriteStamp;
}

/** A pallet of a goods receipt with its closure, or `closure: null` while it is open. */
export interface PalletWithClosure {
  id: string;
  code: string;
  typeKey: string;
  openedAt: Date;
  closure: { closedAt: Date; closedById: string; closedByName: string } | null;
}

/** Opens a pallet on a goods receipt. */
export async function insertPallet(tx: AppDatabase, pallet: NewPallet): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptPallet).values({
    ...stampInsert({ ...pallet.stamp, version: 1 }),
    id,
    branchId: pallet.goodsReceipt.branchId,
    goodsReceiptId: pallet.goodsReceipt.id,
    code: pallet.code,
    typeKey: pallet.typeKey,
    openedAt: pallet.stamp.at,
    openedById: pallet.by.id,
    openedByName: pallet.by.name,
  });
  return id;
}

/** Adds one received unit and its measured attributes. */
export async function insertReceivedUnit(tx: AppDatabase, unit: NewReceivedUnit): Promise<string> {
  const id = uuidv7();
  const stamp = stampInsert({ ...unit.stamp, version: 1 });
  await tx.insert(goodsReceiptReceivedUnit).values({
    ...stamp,
    id,
    branchId: unit.goodsReceipt.branchId,
    goodsReceiptId: unit.goodsReceipt.id,
    expectedReceiptUnitId: unit.expectedReceiptUnitId,
    goodsReceiptPalletId: unit.goodsReceiptPalletId,
    code: unit.code,
    typeKey: unit.typeKey,
    quantityValue: unit.quantity.value,
    quantityUnit: unit.quantity.unit,
    receivedAt: unit.stamp.at,
    receivedById: unit.by.id,
    receivedByName: unit.by.name,
  });
  if (unit.attributes.length > 0) {
    await tx.insert(goodsReceiptReceivedUnitAttribute).values(
      unit.attributes.map((attribute) => ({
        ...stamp,
        ...attribute,
        id: uuidv7(),
        branchId: unit.goodsReceipt.branchId,
        goodsReceiptReceivedUnitId: id,
        source: 'measured',
      })),
    );
  }
  return id;
}

/** Closes a pallet. A pallet that is already closed is refused by the unique index. */
export async function insertPalletClosure(
  tx: AppDatabase,
  closure: NewPalletClosure,
): Promise<string> {
  const id = uuidv7();
  await tx.insert(goodsReceiptPalletClosure).values({
    ...stampInsert({ ...closure.stamp, version: 1 }),
    id,
    branchId: closure.pallet.branchId,
    goodsReceiptPalletId: closure.pallet.id,
    closedAt: closure.stamp.at,
    closedById: closure.by.id,
    closedByName: closure.by.name,
  });
  return id;
}

/** The pallet of this goods receipt with this code and its closure, or null when none is visible to the caller. */
export async function findPalletByCode(
  tx: AppDatabase,
  goodsReceiptId: string,
  code: string,
): Promise<PalletWithClosure | null> {
  const [row] = await tx
    .select({
      id: goodsReceiptPallet.id,
      code: goodsReceiptPallet.code,
      typeKey: goodsReceiptPallet.typeKey,
      openedAt: goodsReceiptPallet.openedAt,
      closedAt: goodsReceiptPalletClosure.closedAt,
      closedById: goodsReceiptPalletClosure.closedById,
      closedByName: goodsReceiptPalletClosure.closedByName,
    })
    .from(goodsReceiptPallet)
    .leftJoin(
      goodsReceiptPalletClosure,
      eq(goodsReceiptPalletClosure.goodsReceiptPalletId, goodsReceiptPallet.id),
    )
    .where(
      and(eq(goodsReceiptPallet.goodsReceiptId, goodsReceiptId), eq(goodsReceiptPallet.code, code)),
    );
  if (!row) {
    return null;
  }
  const { closedAt, closedById, closedByName, ...pallet } = row;
  return {
    ...pallet,
    closure:
      closedAt === null || closedById === null || closedByName === null
        ? null
        : { closedAt, closedById, closedByName },
  };
}

/** How many units are on a pallet. */
export async function countUnitsOnPallet(tx: AppDatabase, palletId: string): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(goodsReceiptReceivedUnit)
    .where(eq(goodsReceiptReceivedUnit.goodsReceiptPalletId, palletId));
  return row?.total ?? 0;
}

/** How many units a goods receipt has received. */
export async function countUnitsOfReceipt(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(goodsReceiptReceivedUnit)
    .where(eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId));
  return row?.total ?? 0;
}

/** The unit received for this declared package on this goods receipt, or null when it has not been received. */
export async function findReceivedUnitOfPackage(
  tx: AppDatabase,
  goodsReceiptId: string,
  expectedReceiptUnitId: string,
): Promise<ReceivedUnitRow | null> {
  const [row] = await tx
    .select()
    .from(goodsReceiptReceivedUnit)
    .where(
      and(
        eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId),
        eq(goodsReceiptReceivedUnit.expectedReceiptUnitId, expectedReceiptUnitId),
      ),
    );
  return row ?? null;
}
