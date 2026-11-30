import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { balance, itemCopy, stockKey } from './schema';

export interface BalanceRead {
  stockKeyId: string;
  baseUnitId: string;
  onHand: string;
  reserved: string;
}

/** Sums stripes for each requested stock key; omits keys with no balance row. */
export async function readBalances(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<BalanceRead[]> {
  if (stockKeyIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      stockKeyId: balance.stockKeyId,
      baseUnitId: itemCopy.baseUnitId,
      onHand: sql<string>`coalesce(sum(${balance.qtyBase}), 0)::text`.mapWith(String),
      reserved: sql<string>`coalesce(sum(${balance.reservedBase}), 0)::text`.mapWith(String),
    })
    .from(balance)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, balance.tenantId), eq(stockKey.id, balance.stockKeyId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .where(inArray(balance.stockKeyId, [...stockKeyIds]))
    .groupBy(balance.stockKeyId, itemCopy.baseUnitId)
    .orderBy(asc(balance.stockKeyId));
  return rows.map((row) => ({
    stockKeyId: row.stockKeyId,
    baseUnitId: row.baseUnitId,
    onHand: row.onHand,
    reserved: row.reserved,
  }));
}
