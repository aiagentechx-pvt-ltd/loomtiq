import { inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { inspectionRequestStockKey } from './schema';

/** One stock key of a request made of handling units, with its unit's code, quantity and lot. */
export interface RequestStockKey {
  readonly stockKeyId: string;
  readonly handlingUnitCode: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly lotCode: string | null;
}

/** The request the keys belong to, the branch that owns it, and the keys. */
export interface RequestStockKeysToStore {
  readonly requestId: string;
  readonly branchId: string;
  readonly keys: readonly RequestStockKey[];
}

/** One multi-row insert; the stamp sets tenant, audit columns and version 1. */
export async function insertRequestStockKeys(
  tx: AppDatabase,
  stamp: WriteStamp,
  { requestId, branchId, keys }: RequestStockKeysToStore,
): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  await tx
    .insert(inspectionRequestStockKey)
    .values(keys.map((key) => ({ ...key, requestId, branchId, ...stampInsert(stamp) })));
}

/** The keys of one request, empty when it is not made of handling units. */
export async function findStockKeysOfRequest(
  tx: AppDatabase,
  requestId: string,
): Promise<readonly RequestStockKey[]> {
  const keysByRequest = await findStockKeysOfRequests(tx, [requestId]);
  return keysByRequest.get(requestId) ?? [];
}

/** One query for any number of requests. A request with no key rows has no entry in the map. */
export async function findStockKeysOfRequests(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, readonly RequestStockKey[]>> {
  const byRequest = new Map<string, RequestStockKey[]>();
  if (requestIds.length === 0) {
    return byRequest;
  }
  const rows = await tx
    .select({
      requestId: inspectionRequestStockKey.requestId,
      stockKeyId: inspectionRequestStockKey.stockKeyId,
      handlingUnitCode: inspectionRequestStockKey.handlingUnitCode,
      quantityValue: inspectionRequestStockKey.quantityValue,
      quantityUnit: inspectionRequestStockKey.quantityUnit,
      lotCode: inspectionRequestStockKey.lotCode,
    })
    .from(inspectionRequestStockKey)
    .where(inArray(inspectionRequestStockKey.requestId, [...requestIds]))
    .orderBy(inspectionRequestStockKey.requestId, inspectionRequestStockKey.stockKeyId);
  for (const { requestId, ...key } of rows) {
    const keys = byRequest.get(requestId) ?? [];
    keys.push(key);
    byRequest.set(requestId, keys);
  }
  return byRequest;
}
