import { and, asc, eq, gt, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, subtractDecimal } from '@loomtiq/decimal';
import { issuableStatuses, issueSourceLocationTypes } from '../domain/allocate-stock';
import { loadAllocationCandidates, type AllocationCandidateRow } from './allocation-queries';
import { findLots } from './lot-repository';
import { materialRequest, materialRequestLine, reservation } from './material-request-schema';
import { lot, stockKey } from './schema';
import { itemCopy } from './schema';

const ZERO = '0';
const OPEN_REQUEST_STATE = 'open';
const HELD_STATUS = 'quality_hold';
const WAITING_PLACE_TYPES: ReadonlySet<string> = new Set(['quality', 'receiving']);

export interface BoardLineRow {
  lineId: string;
  requestId: string;
  number: string;
  forDocumentType: string | null;
  forDocumentCode: string | null;
  neededBy: string;
  branchId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  variantId: string | null;
  baseUnitId: string;
  requestedBase: string;
  /** Reserved and not yet consumed or released. */
  heldBase: string;
  consumedBase: string;
  /** The policy of the line's holds, when they name one. */
  policyId: string | null;
}

export interface BoardLineFilter {
  /** Lines needed up to this many days after the business date; none means no bound. */
  neededWithinDays: number | undefined;
  businessDate: string;
  afterId?: string | undefined;
  limit?: number | undefined;
}

export interface ItemStock {
  /**
   * What the allocation policy could take: unreserved available stock on an issuing place, by
   * expiry date. The line it is for decides which of it has expired.
   */
  freeByExpiry: ReadonlyMap<string | null, string>;
  /** On hand in quality hold anywhere, plus available stock on a quality or receiving place. */
  waiting: string;
}

export function stockPoolKey(branchId: string, itemId: string, variantId: string | null): string {
  return `${branchId}/${itemId}/${variantId ?? ''}`;
}

/** Open requests whose lines are needed in the window, overdue ones included. */
function openRequestInWindow(filter: BoardLineFilter): SQL | undefined {
  return and(
    eq(materialRequest.state, OPEN_REQUEST_STATE),
    filter.neededWithinDays === undefined
      ? undefined
      : lte(
          materialRequest.neededBy,
          sql<string>`(${filter.businessDate}::date + ${filter.neededWithinDays}::int)`,
        ),
  );
}

/** The lines the board can list, so reservations of closed and cancelled requests are never summed. */
function lineIdsInWindow(tx: AppDatabase, filter: BoardLineFilter) {
  return tx
    .select({ id: materialRequestLine.id })
    .from(materialRequestLine)
    .innerJoin(
      materialRequest,
      and(
        eq(materialRequest.tenantId, materialRequestLine.tenantId),
        eq(materialRequest.id, materialRequestLine.materialRequestId),
      ),
    )
    .where(openRequestInWindow(filter));
}

/** What each listed line's reservations hold and have issued, in the item's base unit. */
function reservationTotals(tx: AppDatabase, filter: BoardLineFilter) {
  return tx
    .select({
      lineId: reservation.materialRequestLineId,
      held: sql<string>`sum(${reservation.reservedBase} - ${reservation.consumedBase} - ${reservation.releasedBase})::text`.as(
        'held',
      ),
      consumed: sql<string>`sum(${reservation.consumedBase})::text`.as('consumed'),
      policyId: sql<string>`min(${reservation.policyId})`.as('policy_id'),
    })
    .from(reservation)
    .where(inArray(reservation.materialRequestLineId, lineIdsInWindow(tx, filter)))
    .groupBy(reservation.materialRequestLineId)
    .as('line_totals');
}

/** Lines of open requests needed in the window, overdue lines included, in id order, with what each holds. One query. */
export function loadBoardLines(tx: AppDatabase, filter: BoardLineFilter): Promise<BoardLineRow[]> {
  const totals = reservationTotals(tx, filter);
  const query = tx
    .select({
      lineId: materialRequestLine.id,
      requestId: materialRequest.id,
      number: materialRequest.number,
      forDocumentType: materialRequest.forDocumentType,
      forDocumentCode: materialRequest.forDocumentCode,
      neededBy: materialRequest.neededBy,
      branchId: materialRequestLine.branchId,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      variantId: materialRequestLine.variantId,
      baseUnitId: itemCopy.baseUnitId,
      requestedBase: materialRequestLine.requestedBase,
      heldBase: sql<string>`coalesce(${totals.held}, '0')`,
      consumedBase: sql<string>`coalesce(${totals.consumed}, '0')`,
      policyId: totals.policyId,
    })
    .from(materialRequest)
    .innerJoin(
      materialRequestLine,
      and(
        eq(materialRequestLine.tenantId, materialRequest.tenantId),
        eq(materialRequestLine.materialRequestId, materialRequest.id),
      ),
    )
    .innerJoin(
      itemCopy,
      and(
        eq(itemCopy.tenantId, materialRequest.tenantId),
        eq(itemCopy.id, materialRequestLine.itemId),
      ),
    )
    .leftJoin(totals, eq(totals.lineId, materialRequestLine.id))
    .where(
      and(
        openRequestInWindow(filter),
        filter.afterId ? gt(materialRequestLine.id, filter.afterId) : undefined,
      ),
    )
    .orderBy(asc(materialRequestLine.id));
  return filter.limit === undefined ? query : query.limit(filter.limit);
}

/** Stock in a handling unit is never reserved (INV-M2-T23a): it is issued as a whole unit. */
function isFreeToAllocate(row: AllocationCandidateRow): boolean {
  return (
    row.handlingUnitId === null &&
    issuableStatuses.has(row.status) &&
    issueSourceLocationTypes.has(row.locationType)
  );
}

/**
 * Free and waiting quantity for every branch, item and variant asked. Reuses the allocation
 * candidates, one query for all items, and reads their lots in one more, then adds them up by
 * pool. Lines of one item all see its whole free quantity that is still good on their day (Q11).
 */
export async function loadItemStock(
  tx: AppDatabase,
  filter: { branchIds: readonly string[]; itemIds: readonly string[] },
): Promise<Map<string, ItemStock>> {
  const rows = await loadAllocationCandidates(tx, filter);
  const lotIds = rows.filter(isFreeToAllocate).flatMap((row) => row.lotId ?? []);
  const lots = await findLots(tx, [...new Set(lotIds)]);
  const stock = new Map<string, { freeByExpiry: Map<string | null, string>; waiting: string }>();
  for (const row of rows) {
    if (row.handlingUnitId !== null) {
      continue;
    }
    const key = stockPoolKey(row.branchId, row.itemId, row.variantId);
    const known = stock.get(key) ?? { freeByExpiry: new Map(), waiting: ZERO };
    const unreserved = subtractDecimal(row.onHand, row.reserved);
    if (row.status === HELD_STATUS) {
      known.waiting = addDecimal(known.waiting, row.onHand);
    } else if (isFreeToAllocate(row)) {
      const lot = row.lotId === null ? undefined : lots.get(row.lotId);
      const expiryDate = lot?.expiryDate ?? null;
      const freeOfDate = known.freeByExpiry.get(expiryDate) ?? ZERO;
      known.freeByExpiry.set(expiryDate, addDecimal(freeOfDate, unreserved));
    } else if (issuableStatuses.has(row.status) && WAITING_PLACE_TYPES.has(row.locationType)) {
      known.waiting = addDecimal(known.waiting, unreserved);
    }
    stock.set(key, known);
  }
  return stock;
}

export interface OpenHoldRow {
  reservationId: string;
  materialRequestId: string;
  number: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  baseUnitId: string;
  lotId: string | null;
  lotCode: string | null;
  heldBase: string;
  reservedAt: Date;
  reservedById: string;
  reservedByName: string;
}

export interface OpenHoldFilter {
  branchId: string;
  itemId?: string | undefined;
  after?: { reservedAt: Date; reservationId: string } | undefined;
  limit: number;
}

function openHoldWhere(held: SQL, filter: OpenHoldFilter) {
  return and(
    sql`${held} > 0`,
    eq(reservation.branchId, filter.branchId),
    filter.itemId === undefined ? undefined : eq(itemCopy.id, filter.itemId),
    filter.after === undefined
      ? undefined
      : or(
          gt(reservation.createdAt, filter.after.reservedAt),
          and(
            eq(reservation.createdAt, filter.after.reservedAt),
            gt(reservation.id, filter.after.reservationId),
          ),
        ),
  );
}

/** Open holds, oldest first. One statement. A hold with nothing left is left out. */
export function loadOpenHolds(tx: AppDatabase, filter: OpenHoldFilter): Promise<OpenHoldRow[]> {
  const held = sql<string>`(${reservation.reservedBase} - ${reservation.consumedBase} - ${reservation.releasedBase})`;
  return tx
    .select({
      reservationId: reservation.id,
      materialRequestId: materialRequest.id,
      number: materialRequest.number,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      baseUnitId: itemCopy.baseUnitId,
      lotId: lot.id,
      lotCode: lot.code,
      heldBase: sql<string>`${held}::text`,
      reservedAt: reservation.createdAt,
      reservedById: reservation.createdBy,
      reservedByName: reservation.reservedByName,
    })
    .from(reservation)
    .innerJoin(
      materialRequestLine,
      and(
        eq(materialRequestLine.tenantId, reservation.tenantId),
        eq(materialRequestLine.id, reservation.materialRequestLineId),
      ),
    )
    .innerJoin(
      materialRequest,
      and(
        eq(materialRequest.tenantId, materialRequestLine.tenantId),
        eq(materialRequest.id, materialRequestLine.materialRequestId),
      ),
    )
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, reservation.tenantId), eq(stockKey.id, reservation.stockKeyId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .leftJoin(lot, and(eq(lot.tenantId, stockKey.tenantId), eq(lot.id, stockKey.lotId)))
    .where(openHoldWhere(held, filter))
    .orderBy(asc(reservation.createdAt), asc(reservation.id))
    .limit(filter.limit);
}
