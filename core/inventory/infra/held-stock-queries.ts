import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { handlingUnit } from './handling-unit-schema';
import { balance, itemCopy, lot, stockKey } from './schema';

const HELD_STATUS = 'quality_hold';

export interface HeldStockRow {
  stockKeyId: string;
  handlingUnitCode: string | null;
  onHand: string;
  baseUnitId: string;
}

export interface LotAtBranch {
  readonly branchId: string;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly lotCode: string;
}

/** The held stock keys of one lot at a branch that still have stock, in key order. */
export function queryHeldStockOfLot(tx: AppDatabase, wanted: LotAtBranch): Promise<HeldStockRow[]> {
  const { branchId, itemId, variantId, lotCode } = wanted;
  const onHand = sql<string>`sum(${balance.qtyBase})`;
  return tx
    .select({
      stockKeyId: stockKey.id,
      handlingUnitCode: handlingUnit.code,
      onHand: sql<string>`${onHand}::text`.mapWith(String),
      baseUnitId: itemCopy.baseUnitId,
    })
    .from(stockKey)
    .innerJoin(
      lot,
      and(
        eq(lot.tenantId, stockKey.tenantId),
        // A key's lot is always of its item; saying so lets the lot be found by item and code.
        eq(lot.itemId, stockKey.itemId),
        eq(lot.id, stockKey.lotId),
      ),
    )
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
        eq(stockKey.branchId, branchId),
        eq(stockKey.itemId, itemId),
        variantId === null ? isNull(stockKey.variantId) : eq(stockKey.variantId, variantId),
        eq(stockKey.status, HELD_STATUS),
        eq(lot.code, lotCode),
      ),
    )
    .groupBy(stockKey.id, handlingUnit.code, itemCopy.baseUnitId)
    .having(gt(onHand, '0'))
    .orderBy(asc(stockKey.id));
}
