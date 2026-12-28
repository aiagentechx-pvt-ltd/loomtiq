import type { ObjectStorage } from '@loomtiq/files';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { hasDefectOfBranch } from '../infra/inspection-queries';
import { openDefectPhoto } from './defect-photos';
import { inTenantScope, type QualityReader } from './read-worklist';

export interface DefectPhotoAddress {
  readonly inspectionUnitId: string;
  readonly lineId: string;
  readonly fileId: string;
}

/**
 * The bytes of one photo of a defect in the reader's branch, also when the defect is voided. A defect
 * of another branch or unit, a file of another record and a file whose bytes are gone are not found.
 */
export async function readDefectPhoto(
  reader: QualityReader,
  storage: ObjectStorage,
  { inspectionUnitId, lineId, fileId }: DefectPhotoAddress,
) {
  const file = await inTenantScope(reader, async (tx) => {
    const isInBranch = await hasDefectOfBranch(tx, reader.branchId, { inspectionUnitId, lineId });
    return isInBranch ? openDefectPhoto(tx, lineId, fileId) : null;
  });
  const stored = file ? await storage.get(file.key) : null;
  if (!file || !stored) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return { name: file.name, contentType: file.contentType, body: stored.body };
}
