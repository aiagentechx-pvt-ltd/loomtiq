import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { findStockKeysOfRequest } from './request-stock-key-repository';
import { inspectionRequest } from './schema';

export type NewInspectionRequest = Omit<
  typeof inspectionRequest.$inferInsert,
  | 'createdAt'
  | 'createdBy'
  | 'updatedAt'
  | 'updatedBy'
  | 'version'
  | 'tenantId'
  | 'variantId'
  | 'id'
> & { id: string };

/** Only the command's own row is written here; the stamp sets tenant, audit columns and version 1. */
export async function insertInspectionRequest(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewInspectionRequest,
): Promise<void> {
  await tx.insert(inspectionRequest).values({ ...input, ...stampInsert(stamp), variantId: null });
}

export interface RequestToMove {
  readonly id: string;
  readonly number: string;
  readonly version: number;
  readonly state: string;
  readonly stockKeyId: string | null;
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
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
    })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId))
    .limit(1);
  const [found] = rows;
  if (!found) {
    return null;
  }
  const units = await findStockKeysOfRequest(tx, found.id);
  return { ...found, unitCount: units.length };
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
