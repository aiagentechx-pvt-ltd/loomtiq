import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import type { LedgerCursor } from '../domain/page-cursor';
import { itemCopy, location, movement, movementLine, stockKey } from './schema';

const fromKey = alias(stockKey, 'from_key');
const toKey = alias(stockKey, 'to_key');
const fromLoc = alias(location, 'from_loc');
const toLoc = alias(location, 'to_loc');

export interface LedgerLineRow {
  movementId: string;
  lineId: string;
  movementType: string;
  postedAt: Date;
  businessDate: string;
  reasonCode: string | null;
  sourceDocumentType: string | null;
  sourceDocumentId: string | null;
  sourceDocumentCode: string | null;
  reversalOf: string | null;
  postedById: string;
  postedByName: string;
  quantityValue: string;
  quantityUnit: string;
  baseQuantity: string;
  fromLocationId: string;
  fromLocationCode: string;
  fromStatus: string;
  toStockKeyId: string;
  toLocationId: string;
  toLocationCode: string;
  toStatus: string;
  baseUnitId: string;
}

function ledgerTargetCondition(stockKeyId: string | undefined, itemKeyIds: string[] | undefined) {
  if (stockKeyId !== undefined) {
    return or(
      eq(movementLine.fromStockKeyId, stockKeyId),
      eq(movementLine.toStockKeyId, stockKeyId),
    );
  }
  if (itemKeyIds === undefined) {
    return sql`false`;
  }
  if (itemKeyIds.length === 0) {
    return sql`false`;
  }
  return or(
    inArray(movementLine.fromStockKeyId, itemKeyIds),
    inArray(movementLine.toStockKeyId, itemKeyIds),
  );
}

function ledgerCursorCondition(cursor: LedgerCursor | undefined): SQL | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const postedAt = new Date(cursor.postedAt);
  return or(
    sql`${movement.postedAt} < ${postedAt}`,
    and(eq(movement.postedAt, postedAt), sql`${movementLine.id} < ${cursor.lineId}`),
  );
}

/** Stock key ids of one item (any location or status). */
export async function stockKeyIdsOfItem(tx: AppDatabase, itemId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: stockKey.id })
    .from(stockKey)
    .where(eq(stockKey.itemId, itemId));
  return rows.map((row) => row.id);
}

function ledgerSelect() {
  return {
    movementId: movement.id,
    lineId: movementLine.id,
    movementType: movement.movementType,
    postedAt: movement.postedAt,
    businessDate: movement.businessDate,
    reasonCode: movement.reasonCode,
    sourceDocumentType: movement.sourceDocumentType,
    sourceDocumentId: movement.sourceDocumentId,
    sourceDocumentCode: movement.sourceDocumentCode,
    reversalOf: movement.reversalOf,
    postedById: movement.createdBy,
    postedByName: movement.postedByName,
    quantityValue: movementLine.quantityValue,
    quantityUnit: movementLine.quantityUnit,
    baseQuantity: movementLine.baseQuantity,
    fromLocationId: fromLoc.id,
    fromLocationCode: fromLoc.code,
    fromStatus: fromKey.status,
    toStockKeyId: movementLine.toStockKeyId,
    toLocationId: toLoc.id,
    toLocationCode: toLoc.code,
    toStatus: toKey.status,
    baseUnitId: itemCopy.baseUnitId,
  };
}

/** Ledger lines for a stock key or an item's keys, newest first. */
export function pageLedgerLines(
  tx: AppDatabase,
  filter: {
    stockKeyId?: string | undefined;
    itemKeyIds?: string[] | undefined;
    from?: string | undefined;
    to?: string | undefined;
    movementType?: string | undefined;
    after?: LedgerCursor | undefined;
    limit: number;
  },
): Promise<LedgerLineRow[]> {
  return tx
    .select(ledgerSelect())
    .from(movementLine)
    .innerJoin(
      movement,
      and(eq(movement.tenantId, movementLine.tenantId), eq(movement.id, movementLine.movementId)),
    )
    .innerJoin(
      fromKey,
      and(eq(fromKey.tenantId, movementLine.tenantId), eq(fromKey.id, movementLine.fromStockKeyId)),
    )
    .innerJoin(
      toKey,
      and(eq(toKey.tenantId, movementLine.tenantId), eq(toKey.id, movementLine.toStockKeyId)),
    )
    .innerJoin(
      fromLoc,
      and(eq(fromLoc.tenantId, fromKey.tenantId), eq(fromLoc.id, fromKey.locationId)),
    )
    .innerJoin(toLoc, and(eq(toLoc.tenantId, toKey.tenantId), eq(toLoc.id, toKey.locationId)))
    .innerJoin(itemCopy, and(eq(itemCopy.tenantId, toKey.tenantId), eq(itemCopy.id, toKey.itemId)))
    .where(
      and(
        ledgerTargetCondition(filter.stockKeyId, filter.itemKeyIds),
        filter.from ? sql`${movement.businessDate} >= ${filter.from}` : undefined,
        filter.to ? sql`${movement.businessDate} <= ${filter.to}` : undefined,
        filter.movementType ? eq(movement.movementType, filter.movementType) : undefined,
        ledgerCursorCondition(filter.after),
      ),
    )
    .orderBy(desc(movement.postedAt), desc(movementLine.id))
    .limit(filter.limit);
}

/**
 * The stock keys, of those asked, that already left a movement posted with this disposition id:
 * one statement for all keys. A disposition is applied once, by quality's own decision.
 */
export async function findKeysMovedByDisposition(
  tx: AppDatabase,
  wanted: { dispositionId: string; stockKeyIds: readonly string[] },
): Promise<Set<string>> {
  if (wanted.stockKeyIds.length === 0) {
    return new Set();
  }
  const rows = await tx
    .selectDistinct({ stockKeyId: movementLine.fromStockKeyId })
    .from(movementLine)
    .innerJoin(
      movement,
      and(
        eq(movement.tenantId, movementLine.tenantId),
        eq(movement.branchId, movementLine.branchId),
        eq(movement.id, movementLine.movementId),
      ),
    )
    .where(
      and(
        eq(movement.dispositionId, wanted.dispositionId),
        inArray(movementLine.fromStockKeyId, [...wanted.stockKeyIds]),
      ),
    );
  return new Set(rows.map((row) => row.stockKeyId));
}
