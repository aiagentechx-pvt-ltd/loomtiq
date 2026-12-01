import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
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
