import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { findStockKeysOfRequest } from './request-stock-key-repository';
import { inspectionRequest } from './schema';

/** One inspection request per number in a tenant. */
export const INSPECTION_REQUEST_NUMBER_INDEX = 'inspection_request_tenant_number_uk';
/** One inspection request per source document line in a tenant. */
export const INSPECTION_REQUEST_SOURCE_LINE_INDEX = 'inspection_request_source_line_uidx';

export type NewInspectionRequest = Omit<
  typeof inspectionRequest.$inferInsert,
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id'
> & { id: string };

/** Only the command's own row is written here; the stamp sets tenant, audit columns and version 1. */
export async function insertInspectionRequest(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewInspectionRequest,
): Promise<void> {
  await tx.insert(inspectionRequest).values({ ...input, ...stampInsert(stamp) });
}

/** A request with everything the one that follows it keeps. Null when the branch has no such request. */
export async function findRequestToFollow(
  tx: AppDatabase,
  { requestId, branchId }: { requestId: string; branchId: string },
) {
  const [found] = await tx
    .select({
      number: inspectionRequest.number,
      state: inspectionRequest.state,
      kept: {
        kind: inspectionRequest.kind,
        source: inspectionRequest.source,
        sourceModule: inspectionRequest.sourceModule,
        sourceType: inspectionRequest.sourceType,
        sourceId: inspectionRequest.sourceId,
        sourceLineId: inspectionRequest.sourceLineId,
        itemId: inspectionRequest.itemId,
        variantId: inspectionRequest.variantId,
        supplierId: inspectionRequest.supplierId,
        stockKeyId: inspectionRequest.stockKeyId,
        lotCode: inspectionRequest.lotCode,
        lotValue: inspectionRequest.lotValue,
        lotUnit: inspectionRequest.lotUnit,
        dueDate: inspectionRequest.dueDate,
        priority: inspectionRequest.priority,
      },
    })
    .from(inspectionRequest)
    .where(and(eq(inspectionRequest.id, requestId), eq(inspectionRequest.branchId, branchId)))
    .limit(1);
  return found ?? null;
}

export interface RequestToMove {
  readonly id: string;
  readonly number: string;
  readonly version: number;
  readonly state: string;
  readonly stockKeyId: string | null;
  readonly lotCode: string;
  readonly lotValue: string;
  readonly lotUnit: string;
  /** How many stock key rows the request has; above zero it is made of handling units. */
  readonly unitCount: number;
}

export async function findRequestToMove(
  tx: AppDatabase,
  requestId: string,
): Promise<RequestToMove | null> {
  const rows = await tx
    .select({
      id: inspectionRequest.id,
      number: inspectionRequest.number,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      stockKeyId: inspectionRequest.stockKeyId,
      lotCode: inspectionRequest.lotCode,
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
    })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId))
    .limit(1)
    // Lock the request before inventory, as every other request command does, so a move and a decision never deadlock.
    .for('update');
  const [found] = rows;
  if (!found) {
    return null;
  }
  const units = await findStockKeysOfRequest(tx, found.id);
  return { ...found, unitCount: units.length };
}

export interface RequestToAssign {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly assigneeId: string | null;
}

/** Locks the request so two assignments cannot both pass the version check. */
export async function lockRequestToAssign(
  tx: AppDatabase,
  requestId: string,
): Promise<RequestToAssign | null> {
  const [found] = await tx
    .select({
      id: inspectionRequest.id,
      branchId: inspectionRequest.branchId,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      assigneeId: inspectionRequest.assigneeId,
    })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId))
    .limit(1)
    .for('update');
  return found ?? null;
}

/** The stamp carries the new version. False when the stored version moved on. */
export async function assignRequest(
  tx: AppDatabase,
  request: { id: string; version: number },
  assigned: { assigneeId: string | null; stamp: WriteStamp },
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ assigneeId: assigned.assigneeId, ...stampUpdate(assigned.stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}

/** The stamp carries the new version. False when the stored version moved on. */
export async function moveRequestStock(
  tx: AppDatabase,
  request: { id: string; version: number },
  moved: { stockKeyId: string; state: string; stamp: WriteStamp },
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ stockKeyId: moved.stockKeyId, state: moved.state, ...stampUpdate(moved.stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}

export interface RequestToStart {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly kind: string;
  readonly previousRequestId: string | null;
  readonly supplierId: string | null;
  readonly itemId: string;
  readonly stockKeyId: string | null;
  readonly lotCode: string;
  readonly lotValue: string;
  readonly lotUnit: string;
  readonly sourceModule: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly sourceLineId: string | null;
}

/** Locks the request row until the transaction ends, so two starts cannot both pass the checks. */
export async function lockRequestToStart(
  tx: AppDatabase,
  requestId: string,
): Promise<RequestToStart | null> {
  const [found] = await tx
    .select({
      id: inspectionRequest.id,
      branchId: inspectionRequest.branchId,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      kind: inspectionRequest.kind,
      previousRequestId: inspectionRequest.previousRequestId,
      supplierId: inspectionRequest.supplierId,
      itemId: inspectionRequest.itemId,
      stockKeyId: inspectionRequest.stockKeyId,
      lotCode: inspectionRequest.lotCode,
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
      sourceModule: inspectionRequest.sourceModule,
      sourceType: inspectionRequest.sourceType,
      sourceId: inspectionRequest.sourceId,
      sourceLineId: inspectionRequest.sourceLineId,
    })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId))
    .limit(1)
    .for('update');
  return found ?? null;
}

/** Moves a `ready` request to `in_progress`. The stamp carries the new version. False when the stored version moved on. */
export async function startRequest(
  tx: AppDatabase,
  request: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ state: 'in_progress', ...stampUpdate(stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}

/** Moves an `in_progress` request to `awaiting_decision`. The stamp carries the new version. False when the stored version or state moved on. */
export async function finishRequestInspection(
  tx: AppDatabase,
  request: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ state: 'awaiting_decision', ...stampUpdate(stamp) })
    .where(
      and(
        eq(inspectionRequest.id, request.id),
        eq(inspectionRequest.version, request.version),
        eq(inspectionRequest.state, 'in_progress'),
      ),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}
