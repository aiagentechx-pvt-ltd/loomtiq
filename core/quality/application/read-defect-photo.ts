import type { ObjectStorage } from '@loomtiq/files';
import { z } from 'zod';
import { hasDefectOfBranch } from '../infra/inspection-queries';
import { notFound } from './capture-support';
import { openDefectPhoto } from './defect-photos';
import { inTenantScope, type QualityReader } from './read-worklist';

const photoAddressSchema = z.object({
  inspectionUnitId: z.uuid(),
  lineId: z.uuid(),
  fileId: z.uuid(),
});

/**
 * The bytes of one photo of a defect in the reader's branch, also when the defect is voided. A defect
 * of another branch or unit, a file of another record and a file whose bytes are gone are not
 * found, and neither is an address that is not made of ids.
 */
export async function readDefectPhoto(
  reader: QualityReader,
  storage: ObjectStorage,
  address: unknown,
) {
  const parsed = photoAddressSchema.safeParse(address);
  if (!parsed.success) {
    throw notFound();
  }
  const { inspectionUnitId, lineId, fileId } = parsed.data;
  const file = await inTenantScope(reader, async (tx) => {
    const isInBranch = await hasDefectOfBranch(tx, reader.branchId, { inspectionUnitId, lineId });
    return isInBranch ? openDefectPhoto(tx, lineId, fileId) : null;
  });
  const stored = file ? await storage.get(file.key) : null;
  if (!file || !stored) {
    throw notFound();
  }
  return { name: file.name, contentType: file.contentType, body: stored.body };
}
