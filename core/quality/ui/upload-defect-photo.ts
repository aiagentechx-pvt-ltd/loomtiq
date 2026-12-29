import { attachmentSchema } from '@loomtiq/contracts';
import { uploadFile } from '@loomtiq/ui/form';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { InspectionOutcome, StoredPhoto } from './quality-inspection-api';

const NOT_STORED = { code: 'FILE-UPLOAD', message: 'The photo was not stored.' };

/** Stores one photo through the kit's three upload steps. A refusal keeps the server's words, such as its size limit. */
export async function uploadDefectPhoto(
  fetchImpl: typeof fetch,
  file: File,
): Promise<InspectionOutcome<StoredPhoto>> {
  const uploaded = await uploadFile(fetchImpl, file);
  if (uploaded.ok) {
    const { attachmentId, name } = attachmentSchema.parse(uploaded.body);
    return { ok: true, result: { id: attachmentId, name } };
  }
  const refusal = writeFailureSchema.safeParse(uploaded.body);
  return { ok: false, failure: refusal.success ? refusal.data : NOT_STORED };
}
