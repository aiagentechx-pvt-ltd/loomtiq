import { and, asc, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { itemCopy, itemVariantCopy, location, stockKey } from './schema';
import { materialRequest, materialRequestLine, reservation } from './material-request-schema';

export interface MaterialRequestHeaderRow {
  id: string;
  number: string;
  state: string;
  version: number;
  note: string | null;
  forDocumentType: string | null;
  forDocumentCode: string | null;
  neededBy: string;
  toLocationId: string;
  toLocationCode: string;
  raisedAt: Date;
  raisedById: string;
  raisedByName: string;
}

export interface RequestLineRow {
  lineId: string;
  lineNo: number;
  requestId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  baseUnitId: string;
  variantId: string | null;
  variantCode: string | null;
  variantLabel: string | null;
  requestedBase: string;
}

/** What the reservations of one line add up to, in the item's base unit. */
export interface LineTotalsRow {
  lineId: string;
  held: string;
  consumed: string;
}

export interface ReservationDetailRow {
  reservationId: string;
  requestLineId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  baseUnitId: string;
  stockKeyId: string;
  locationId: string;
  locationCode: string;
  reservedBase: string;
  consumedBase: string;
  releasedBase: string;
  policyId: string;
  policyVersion: number;
  reservedAt: Date;
  reservedById: string;
  reservedByName: string;
}

const headerColumns = {
  id: materialRequest.id,
  number: materialRequest.number,
  state: materialRequest.state,
  version: materialRequest.version,
  note: materialRequest.note,
  forDocumentType: materialRequest.forDocumentType,
  forDocumentCode: materialRequest.forDocumentCode,
  neededBy: materialRequest.neededBy,
  toLocationId: location.id,
  toLocationCode: location.code,
  raisedAt: materialRequest.createdAt,
  raisedById: materialRequest.createdBy,
  raisedByName: materialRequest.raisedByName,
};

/** Requests of the caller's scope, newest first (ids are time-ordered), one row past the page for the cursor. */
export function pageMaterialRequests(
  tx: AppDatabase,
  filter: { state: string | undefined; afterId: string | undefined; limit: number },
): Promise<MaterialRequestHeaderRow[]> {
  return tx
    .select(headerColumns)
    .from(materialRequest)
    .innerJoin(
      location,
      and(
        eq(location.tenantId, materialRequest.tenantId),
        eq(location.id, materialRequest.toLocationId),
      ),
    )
    .where(
      and(
        filter.state ? eq(materialRequest.state, filter.state) : undefined,
        filter.afterId ? lt(materialRequest.id, filter.afterId) : undefined,
      ),
    )
    .orderBy(desc(materialRequest.id))
    .limit(filter.limit);
}

export async function findMaterialRequestHeader(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<MaterialRequestHeaderRow | null> {
  const rows = await tx
    .select(headerColumns)
    .from(materialRequest)
    .innerJoin(
      location,
      and(
        eq(location.tenantId, materialRequest.tenantId),
        eq(location.id, materialRequest.toLocationId),
      ),
    )
    .where(eq(materialRequest.id, materialRequestId))
    .limit(1);
  return rows[0] ?? null;
}

/** The branch of a request the caller's scope can see, or null when there is none. */
export async function findMaterialRequestBranch(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<string | null> {
  const rows = await tx
    .select({ branchId: materialRequest.branchId })
    .from(materialRequest)
    .where(eq(materialRequest.id, materialRequestId))
    .limit(1);
  return rows[0]?.branchId ?? null;
}

/** Line count per request, from one grouped query. */
export async function countRequestLines(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<Map<string, number>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      requestId: materialRequestLine.materialRequestId,
      lineCount: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(materialRequestLine)
    .where(inArray(materialRequestLine.materialRequestId, [...requestIds]))
    .groupBy(materialRequestLine.materialRequestId);
  return new Map(rows.map((row) => [row.requestId, row.lineCount]));
}

export function loadRequestLines(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<RequestLineRow[]> {
  return tx
    .select({
      lineId: materialRequestLine.id,
      lineNo: materialRequestLine.lineNo,
      requestId: materialRequestLine.materialRequestId,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      baseUnitId: itemCopy.baseUnitId,
      variantId: itemVariantCopy.id,
      variantCode: itemVariantCopy.code,
      variantLabel: itemVariantCopy.label,
      requestedBase: materialRequestLine.requestedBase,
    })
    .from(materialRequestLine)
    .innerJoin(
      itemCopy,
      and(
        eq(itemCopy.tenantId, materialRequestLine.tenantId),
        eq(itemCopy.id, materialRequestLine.itemId),
      ),
    )
    .leftJoin(
      itemVariantCopy,
      and(
        eq(itemVariantCopy.tenantId, materialRequestLine.tenantId),
        eq(itemVariantCopy.id, materialRequestLine.variantId),
      ),
    )
    .where(inArray(materialRequestLine.materialRequestId, [...requestIds]))
    .orderBy(asc(materialRequestLine.materialRequestId), asc(materialRequestLine.lineNo));
}

/** Held and consumed base quantity per line, from one grouped query over the reservations. */
export async function totalReservationsByLine(
  tx: AppDatabase,
  lineIds: readonly string[],
): Promise<Map<string, LineTotalsRow>> {
  if (lineIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      lineId: reservation.materialRequestLineId,
      held: sql<string>`coalesce(sum(${reservation.reservedBase} - ${reservation.consumedBase} - ${reservation.releasedBase}), 0)::text`.mapWith(
        String,
      ),
      consumed: sql<string>`coalesce(sum(${reservation.consumedBase}), 0)::text`.mapWith(String),
    })
    .from(reservation)
    .where(inArray(reservation.materialRequestLineId, [...lineIds]))
    .groupBy(reservation.materialRequestLineId);
  return new Map(rows.map((row) => [row.lineId, row]));
}

/** Whether anything was issued against the request, in part or in whole units. A return does not undo it. */
export async function hasIssuedQuantity(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<boolean> {
  const issued = await tx
    .select({ reservationId: reservation.id })
    .from(reservation)
    .innerJoin(
      materialRequestLine,
      and(
        eq(materialRequestLine.tenantId, reservation.tenantId),
        eq(materialRequestLine.id, reservation.materialRequestLineId),
      ),
    )
    .where(
      and(
        eq(materialRequestLine.materialRequestId, materialRequestId),
        gt(reservation.consumedBase, '0'),
      ),
    )
    .limit(1);
  return issued.length > 0;
}

/** The reservations of one request, oldest first, with their key's item and place. */
export function loadRequestReservations(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<ReservationDetailRow[]> {
  return tx
    .select({
      reservationId: reservation.id,
      requestLineId: reservation.materialRequestLineId,
      itemId: itemCopy.id,
      itemCode: itemCopy.code,
      itemName: itemCopy.name,
      baseUnitId: itemCopy.baseUnitId,
      stockKeyId: reservation.stockKeyId,
      locationId: location.id,
      locationCode: location.code,
      reservedBase: reservation.reservedBase,
      consumedBase: reservation.consumedBase,
      releasedBase: reservation.releasedBase,
      policyId: reservation.policyId,
      policyVersion: reservation.policyVersion,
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
      stockKey,
      and(eq(stockKey.tenantId, reservation.tenantId), eq(stockKey.id, reservation.stockKeyId)),
    )
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .innerJoin(
      location,
      and(eq(location.tenantId, stockKey.tenantId), eq(location.id, stockKey.locationId)),
    )
    .where(eq(materialRequestLine.materialRequestId, materialRequestId))
    .orderBy(asc(reservation.id));
}
