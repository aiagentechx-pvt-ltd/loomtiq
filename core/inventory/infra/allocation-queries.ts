import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { physicalLocationTypes } from '../domain/location-type';
import { materialRequest, materialRequestLine, reservation } from './material-request-schema';
import { balance, itemCopy, location, stockKey } from './schema';

export interface AllocationLineRow {
  lineId: string;
  lineNo: number;
  requestId: string;
  requestNumber: string;
  requestState: string;
  neededBy: string;
  branchId: string;
  itemId: string;
  variantId: string | null;
  baseUnitId: string;
  requestedBase: string;
  /** Reserved and not yet released, consumed or not: what the line already has a claim on. */
  claimedBase: string;
}

export interface AllocationCandidateRow {
  stockKeyId: string;
  branchId: string;
  itemId: string;
  variantId: string | null;
  locationId: string;
  locationCode: string;
  locationType: string;
  status: string;
  handlingUnitId: string | null;
  lotId: string | null;
  onHand: string;
  reserved: string;
  /** The stock key's creation: when stock first arrived at that place (Q5). */
  firstInAt: Date;
}

const physicalTypes = [...physicalLocationTypes];

/** The request lines asked for, with their request and what each line already holds or issued. */
export async function loadAllocationLines(
  tx: AppDatabase,
  requestLineIds: readonly string[],
): Promise<AllocationLineRow[]> {
  const lines = await tx
    .select({
      lineId: materialRequestLine.id,
      lineNo: materialRequestLine.lineNo,
      requestId: materialRequest.id,
      requestNumber: materialRequest.number,
      requestState: materialRequest.state,
      neededBy: materialRequest.neededBy,
      branchId: materialRequestLine.branchId,
      itemId: materialRequestLine.itemId,
      variantId: materialRequestLine.variantId,
      baseUnitId: itemCopy.baseUnitId,
      requestedBase: materialRequestLine.requestedBase,
    })
    .from(materialRequestLine)
    .innerJoin(
      materialRequest,
      and(
        eq(materialRequest.tenantId, materialRequestLine.tenantId),
        eq(materialRequest.id, materialRequestLine.materialRequestId),
      ),
    )
    .innerJoin(
      itemCopy,
      and(
        eq(itemCopy.tenantId, materialRequestLine.tenantId),
        eq(itemCopy.id, materialRequestLine.itemId),
      ),
    )
    .where(inArray(materialRequestLine.id, [...requestLineIds]));
  if (lines.length === 0) {
    return [];
  }
  const claims = await tx
    .select({
      lineId: reservation.materialRequestLineId,
      claimed:
        sql<string>`coalesce(sum(${reservation.reservedBase} - ${reservation.releasedBase}), 0)::text`.mapWith(
          String,
        ),
    })
    .from(reservation)
    .where(inArray(reservation.materialRequestLineId, [...requestLineIds]))
    .groupBy(reservation.materialRequestLineId);
  const claimedByLine = new Map(claims.map((claim) => [claim.lineId, claim.claimed]));
  return lines.map((line) => ({ ...line, claimedBase: claimedByLine.get(line.lineId) ?? '0' }));
}

/** Every stock key of the branches and items asked, on a physical place, with on-hand above zero. One query. */
export function loadAllocationCandidates(
  tx: AppDatabase,
  filter: { branchIds: readonly string[]; itemIds: readonly string[] },
): Promise<AllocationCandidateRow[]> {
  return tx
    .select({
      stockKeyId: stockKey.id,
      branchId: stockKey.branchId,
      itemId: stockKey.itemId,
      variantId: stockKey.variantId,
      locationId: location.id,
      locationCode: location.code,
      locationType: location.locationType,
      status: stockKey.status,
      handlingUnitId: stockKey.handlingUnitId,
      lotId: stockKey.lotId,
      firstInAt: stockKey.createdAt,
      onHand: sql<string>`coalesce(sum(${balance.qtyBase}), 0)::text`.mapWith(String),
      reserved: sql<string>`coalesce(sum(${balance.reservedBase}), 0)::text`.mapWith(String),
    })
    .from(location)
    .innerJoin(
      stockKey,
      and(eq(stockKey.tenantId, location.tenantId), eq(stockKey.locationId, location.id)),
    )
    .innerJoin(
      balance,
      and(eq(balance.tenantId, location.tenantId), eq(balance.stockKeyId, stockKey.id)),
    )
    .where(
      and(
        inArray(stockKey.branchId, [...filter.branchIds]),
        inArray(stockKey.itemId, [...filter.itemIds]),
        inArray(location.locationType, physicalTypes),
      ),
    )
    .groupBy(
      stockKey.id,
      stockKey.branchId,
      stockKey.itemId,
      stockKey.variantId,
      stockKey.status,
      stockKey.handlingUnitId,
      stockKey.lotId,
      stockKey.createdAt,
      location.id,
      location.code,
      location.locationType,
    )
    .having(sql`coalesce(sum(${balance.qtyBase}), 0) > 0`);
}
