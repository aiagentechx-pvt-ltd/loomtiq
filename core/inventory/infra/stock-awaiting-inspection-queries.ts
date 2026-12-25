import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { handlingUnit } from './handling-unit-schema';
import { awaitsInspection } from './measure-queries';
import { balance, itemCopy, lot, stockKey } from './schema';

export interface AwaitingStockRow {
  stockKeyId: string;
  itemId: string;
  variantId: string | null;
  lotCode: string;
  handlingUnitCode: string | null;
  onHand: string;
  baseUnitId: string;
}

/** A stored lot, and the variant of its item that is asked for. */
export interface VariantOfLot {
  readonly lotId: string;
  readonly itemId: string;
  readonly variantId: string | null;
}

/** A lot has one item. Naming the item too lets the query use the index on the key's identity. */
function isOfLot({ lotId, itemId, variantId }: VariantOfLot) {
  return and(
    eq(stockKey.itemId, itemId),
    variantId === null ? isNull(stockKey.variantId) : eq(stockKey.variantId, variantId),
    eq(stockKey.lotId, lotId),
  );
}

/** The stock keys of these lots at the branch that wait for an inspection and have stock, in key order. */
export async function queryStockAwaitingInspection(
  tx: AppDatabase,
  wanted: { readonly branchId: string; readonly lots: readonly VariantOfLot[] },
): Promise<AwaitingStockRow[]> {
  // Without a lot, `or()` adds no condition and all the stock of the branch would come back.
  if (wanted.lots.length === 0) {
    return [];
  }
  const onHand = sql<string>`sum(${balance.qtyBase})`;
  return tx
    .select({
      stockKeyId: stockKey.id,
      itemId: stockKey.itemId,
      variantId: stockKey.variantId,
      lotCode: lot.code,
      handlingUnitCode: handlingUnit.code,
      onHand: sql<string>`${onHand}::text`.mapWith(String),
      baseUnitId: itemCopy.baseUnitId,
    })
    .from(stockKey)
    .innerJoin(lot, and(eq(lot.tenantId, stockKey.tenantId), eq(lot.id, stockKey.lotId)))
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .innerJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .leftJoin(
      handlingUnit,
      and(
        eq(handlingUnit.tenantId, stockKey.tenantId),
        eq(handlingUnit.id, stockKey.handlingUnitId),
      ),
    )
    .where(
      and(
        eq(stockKey.branchId, wanted.branchId),
        awaitsInspection,
        or(...wanted.lots.map(isOfLot)),
      ),
    )
    .groupBy(stockKey.id, lot.code, handlingUnit.code, itemCopy.baseUnitId)
    .having(gt(onHand, '0'))
    .orderBy(asc(stockKey.id));
}
