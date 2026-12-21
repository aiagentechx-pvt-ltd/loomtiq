import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { findStockKeysOfRequest, type RequestStockKey } from './request-stock-key-repository';
import { disposition, inspectionRequest } from './schema';

export interface RequestToDecide {
  readonly id: string;
  readonly version: number;
  readonly state: string;
  readonly stockKeyId: string | null;
  readonly lotValue: string;
  readonly lotUnit: string;
  /** The request's stock key rows, empty when it is not made of handling units. */
  readonly stockKeys: readonly RequestStockKey[];
}

export type NewDisposition = Omit<
  typeof disposition.$inferInsert,
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id'
> & { id: string };

export async function findRequestToDecide(
  tx: AppDatabase,
  requestId: string,
): Promise<RequestToDecide | null> {
  const rows = await tx
    .select({
      id: inspectionRequest.id,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      stockKeyId: inspectionRequest.stockKeyId,
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
    })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId))
    .limit(1);
  const found = rows[0];
  if (!found) {
    return null;
  }
  return { ...found, stockKeys: await findStockKeysOfRequest(tx, found.id) };
}

export async function insertDisposition(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewDisposition,
): Promise<void> {
  await tx.insert(disposition).values({ ...input, ...stampInsert(stamp) });
}

/** The stamp carries the new version. False when the stored version moved on. */
export async function markRequestDecided(
  tx: AppDatabase,
  request: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ state: 'decided', ...stampUpdate(stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}
