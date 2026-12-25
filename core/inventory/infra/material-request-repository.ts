import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { materialRequest, materialRequestLine } from './material-request-schema';

export interface MaterialRequestRecord {
  id: string;
  branchId: string;
  number: string;
  forDocumentType: string | null;
  forDocumentId: string | null;
  forDocumentCode: string | null;
  toLocationId: string;
  state: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export interface NewMaterialRequest {
  id: string;
  branchId: string;
  number: string;
  forDocumentType: string | null;
  forDocumentId: string | null;
  forDocumentCode: string | null;
  neededBy: string;
  raisedOn: string;
  toLocationId: string;
  note: string | null;
  raisedByName: string;
}

export interface NewMaterialRequestLine {
  id: string;
  itemId: string;
  variantId: string | null;
  requestedQuantityValue: string;
  requestedQuantityUnit: string;
  requestedBase: string;
}

export const MATERIAL_REQUEST_NUMBER_INDEX = 'material_request_tenant_number_uidx';

export async function insertMaterialRequest(
  tx: AppDatabase,
  input: {
    stamp: WriteStamp;
    request: NewMaterialRequest;
    lines: readonly NewMaterialRequestLine[];
  },
): Promise<void> {
  const { stamp, request, lines } = input;
  await tx.insert(materialRequest).values({ ...stampInsert(stamp), ...request, state: 'open' });
  await tx.insert(materialRequestLine).values(
    lines.map((line, index) => ({
      ...stampInsert(stamp),
      ...line,
      branchId: request.branchId,
      materialRequestId: request.id,
      lineNo: index + 1,
    })),
  );
}

const recordColumns = {
  id: materialRequest.id,
  branchId: materialRequest.branchId,
  number: materialRequest.number,
  forDocumentType: materialRequest.forDocumentType,
  forDocumentId: materialRequest.forDocumentId,
  forDocumentCode: materialRequest.forDocumentCode,
  toLocationId: materialRequest.toLocationId,
  state: materialRequest.state,
  version: materialRequest.version,
  updatedAt: materialRequest.updatedAt,
  updatedBy: materialRequest.updatedBy,
};

/** The requests the lines belong to, each once, in id order. */
export async function findRequestIdsOfLines(
  tx: AppDatabase,
  requestLineIds: readonly string[],
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: materialRequestLine.materialRequestId })
    .from(materialRequestLine)
    .where(inArray(materialRequestLine.id, [...requestLineIds]))
    .orderBy(asc(materialRequestLine.materialRequestId));
  return rows.map((row) => row.id);
}

/**
 * Holds these requests until the transaction ends and returns them as they are now. Rows are
 * taken in id order so two commands over the same requests wait for each other instead of
 * deadlocking. Every command that changes a request's holds or state first
 * calls this or `lockRequestOfBranch`.
 */
export function lockMaterialRequests(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<MaterialRequestRecord[]> {
  return tx
    .select(recordColumns)
    .from(materialRequest)
    .where(inArray(materialRequest.id, [...requestIds]))
    .orderBy(asc(materialRequest.id))
    .for('update');
}

/**
 * Locks one request until the transaction ends. The branch is in the condition, so a request of
 * another branch is not found and not locked.
 */
export async function lockRequestOfBranch(
  tx: AppDatabase,
  wanted: { readonly materialRequestId: string; readonly branchId: string },
): Promise<MaterialRequestRecord | null> {
  const [request] = await tx
    .select(recordColumns)
    .from(materialRequest)
    .where(
      and(
        eq(materialRequest.id, wanted.materialRequestId),
        eq(materialRequest.branchId, wanted.branchId),
      ),
    )
    .for('update');
  return request ?? null;
}

/** Moves the request to a new state, only if the stored version is still the one read. */
async function updateRequestRow(
  tx: AppDatabase,
  input: {
    current: { id: string; version: number };
    values: { state: 'cancelled'; cancelReasonCode: string } | { state: 'closed' };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(materialRequest)
    .set({
      ...input.values,
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(
        eq(materialRequest.id, input.current.id),
        eq(materialRequest.version, input.current.version),
      ),
    )
    .returning({ id: materialRequest.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Cancels the request only if the stored version is still the one read. */
export function cancelMaterialRequestRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; reasonCode: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const { current, reasonCode, stamp } = input;
  return updateRequestRow(tx, {
    current,
    values: { state: 'cancelled', cancelReasonCode: reasonCode },
    stamp,
  });
}

/** Closes the request only if the stored version is still the one read. */
export function closeMaterialRequestRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  return updateRequestRow(tx, {
    current: input.current,
    values: { state: 'closed' },
    stamp: input.stamp,
  });
}
