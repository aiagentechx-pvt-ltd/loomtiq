import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { balance, itemCopy, stockKey } from './schema';

/** The only stripe a posting writes until INV-T04. */
const POSTING_STRIPE = 0;

/** A stock key's status and what is reserved on it, summed over stripes. */
export interface KeyStatusAndReserved {
  readonly status: string;
  readonly reserved: string;
}

/** One read of status and reserved quantity for the keys; a key that is not visible is absent. */
export async function readStatusAndReservedByKey(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, KeyStatusAndReserved>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      stockKeyId: stockKey.id,
      status: stockKey.status,
      reserved: sql<string>`coalesce(sum(${balance.reservedBase}), 0)::text`.mapWith(String),
    })
    .from(stockKey)
    .leftJoin(
      balance,
      and(eq(balance.tenantId, stockKey.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(inArray(stockKey.id, [...stockKeyIds]))
    .groupBy(stockKey.id, stockKey.status);
  return new Map(
    rows.map(({ stockKeyId, ...facts }): [string, KeyStatusAndReserved] => [stockKeyId, facts]),
  );
}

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

/** The quantities of one balance row, held by this transaction until it ends. */
export interface LockedBalance {
  readonly onHand: string;
  readonly reserved: string;
}

/** Locks the balances of a branch in stock key id order and reads them; a key with no row is absent. */
export async function lockBalances(
  tx: AppDatabase,
  wanted: { readonly branchId: string; readonly stockKeyIds: readonly string[] },
): Promise<ReadonlyMap<string, LockedBalance>> {
  const rows = await tx
    .select({
      stockKeyId: balance.stockKeyId,
      onHand: balance.qtyBase,
      reserved: balance.reservedBase,
    })
    .from(balance)
    .where(
      and(
        inArray(balance.stockKeyId, [...wanted.stockKeyIds]),
        eq(balance.branchId, wanted.branchId),
        eq(balance.stripe, POSTING_STRIPE),
      ),
    )
    .orderBy(asc(balance.stockKeyId))
    .for('no key update');
  return new Map(rows.map(({ stockKeyId, ...locked }) => [stockKeyId, locked]));
}

/**
 * On-hand per stock key, summed over stripes, from the balance table alone. For large key sets:
 * joining the keys and items lets row-level security estimates drive the read from every key.
 */
export async function readOnHandByKey(
  tx: AppDatabase,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      stockKeyId: balance.stockKeyId,
      onHand: sql<string>`coalesce(sum(${balance.qtyBase}), 0)::text`.mapWith(String),
    })
    .from(balance)
    .where(inArray(balance.stockKeyId, [...stockKeyIds]))
    .groupBy(balance.stockKeyId);
  return new Map(rows.map((row) => [row.stockKeyId, row.onHand]));
}
