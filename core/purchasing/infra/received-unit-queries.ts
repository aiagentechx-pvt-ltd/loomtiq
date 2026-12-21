import { asc, count, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { expectedReceiptUnit } from './declared-package-schema';
import {
  goodsReceiptPallet,
  goodsReceiptPalletClosure,
  goodsReceiptReceivedUnit,
  goodsReceiptReceivedUnitAttribute,
} from './received-unit-schema';
import { expectedReceiptLine } from './schema';

type AttributeRow = typeof goodsReceiptReceivedUnitAttribute.$inferSelect;

/** A received unit with the code of its pallet and the order line its declared package was on. */
export interface ReceivedUnitOfReceipt {
  id: string;
  expectedReceiptUnitId: string;
  palletCode: string;
  purchaseOrderLineId: string;
  code: string;
  typeKey: string;
  quantityValue: string;
  quantityUnit: string;
  receivedAt: Date;
  receivedById: string;
  receivedByName: string;
  attributes: AttributeRow[];
}

export interface PalletOfReceipt {
  id: string;
  code: string;
  typeKey: string;
  openedAt: Date;
  openedByName: string;
  unitCount: number;
  closure: { closedAt: Date; closedById: string; closedByName: string } | null;
}

/** Every unit a goods receipt received in the caller's scope, in received order, with its attributes: two queries. */
export async function findReceivedUnitsOfReceipt(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<ReceivedUnitOfReceipt[]> {
  const units = await tx
    .select({
      id: goodsReceiptReceivedUnit.id,
      expectedReceiptUnitId: goodsReceiptReceivedUnit.expectedReceiptUnitId,
      palletCode: goodsReceiptPallet.code,
      purchaseOrderLineId: expectedReceiptLine.purchaseOrderLineId,
      code: goodsReceiptReceivedUnit.code,
      typeKey: goodsReceiptReceivedUnit.typeKey,
      quantityValue: goodsReceiptReceivedUnit.quantityValue,
      quantityUnit: goodsReceiptReceivedUnit.quantityUnit,
      receivedAt: goodsReceiptReceivedUnit.receivedAt,
      receivedById: goodsReceiptReceivedUnit.receivedById,
      receivedByName: goodsReceiptReceivedUnit.receivedByName,
    })
    .from(goodsReceiptReceivedUnit)
    .innerJoin(
      goodsReceiptPallet,
      eq(goodsReceiptPallet.id, goodsReceiptReceivedUnit.goodsReceiptPalletId),
    )
    .innerJoin(
      expectedReceiptUnit,
      eq(expectedReceiptUnit.id, goodsReceiptReceivedUnit.expectedReceiptUnitId),
    )
    .innerJoin(
      expectedReceiptLine,
      eq(expectedReceiptLine.id, expectedReceiptUnit.expectedReceiptLineId),
    )
    .where(eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId))
    .orderBy(asc(goodsReceiptReceivedUnit.receivedAt), asc(goodsReceiptReceivedUnit.id));
  if (units.length === 0) {
    return [];
  }
  const attributes = await tx
    .select()
    .from(goodsReceiptReceivedUnitAttribute)
    .where(
      inArray(
        goodsReceiptReceivedUnitAttribute.goodsReceiptReceivedUnitId,
        units.map((unit) => unit.id),
      ),
    )
    .orderBy(asc(goodsReceiptReceivedUnitAttribute.id));
  return units.map((unit) => ({
    ...unit,
    attributes: attributes.filter((attribute) => attribute.goodsReceiptReceivedUnitId === unit.id),
  }));
}

/** Every pallet of a goods receipt in the caller's scope, in opened order, with its unit count and closure: one query. */
export async function findPalletsOfReceipt(
  tx: AppDatabase,
  goodsReceiptId: string,
): Promise<PalletOfReceipt[]> {
  const rows = await tx
    .select({
      id: goodsReceiptPallet.id,
      code: goodsReceiptPallet.code,
      typeKey: goodsReceiptPallet.typeKey,
      openedAt: goodsReceiptPallet.openedAt,
      openedByName: goodsReceiptPallet.openedByName,
      unitCount: count(goodsReceiptReceivedUnit.id),
      closedAt: goodsReceiptPalletClosure.closedAt,
      closedById: goodsReceiptPalletClosure.closedById,
      closedByName: goodsReceiptPalletClosure.closedByName,
    })
    .from(goodsReceiptPallet)
    .leftJoin(
      goodsReceiptReceivedUnit,
      eq(goodsReceiptReceivedUnit.goodsReceiptPalletId, goodsReceiptPallet.id),
    )
    .leftJoin(
      goodsReceiptPalletClosure,
      eq(goodsReceiptPalletClosure.goodsReceiptPalletId, goodsReceiptPallet.id),
    )
    .where(eq(goodsReceiptPallet.goodsReceiptId, goodsReceiptId))
    .groupBy(goodsReceiptPallet.id, goodsReceiptPalletClosure.id)
    .orderBy(asc(goodsReceiptPallet.openedAt), asc(goodsReceiptPallet.id));
  return rows.map(({ closedAt, closedById, closedByName, ...pallet }) => ({
    ...pallet,
    closure:
      closedAt === null || closedById === null || closedByName === null
        ? null
        : { closedAt, closedById, closedByName },
  }));
}
