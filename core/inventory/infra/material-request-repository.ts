import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { materialRequest, materialRequestLine } from './material-request-schema';

export interface MaterialRequestRecord {
  id: string;
  branchId: string;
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

export async function findMaterialRequest(
  tx: AppDatabase,
  id: string,
): Promise<MaterialRequestRecord | null> {
  const rows = await tx
    .select({
      id: materialRequest.id,
      branchId: materialRequest.branchId,
      state: materialRequest.state,
      version: materialRequest.version,
      updatedAt: materialRequest.updatedAt,
      updatedBy: materialRequest.updatedBy,
    })
    .from(materialRequest)
    .where(eq(materialRequest.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/** Cancels the request only if the stored version is still the one read. */
export async function cancelMaterialRequestRow(
  tx: AppDatabase,
  input: { current: { id: string; version: number }; reasonCode: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(materialRequest)
    .set({
      state: 'cancelled',
      cancelReasonCode: input.reasonCode,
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
