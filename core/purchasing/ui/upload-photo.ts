import { attachmentSchema } from '@loomtiq/contracts';
import { uploadFile } from '@loomtiq/ui/form';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { PhotoUploadResult } from './purchasing-read-api';

const UPLOAD_FAILURE = { code: 'FILE-UPLOAD', message: 'The photo was not stored.' };

/** Stores one photo through the kit's three upload steps and names the file by its attachment. */
export async function uploadPhoto(file: File, fetchImpl: typeof fetch): Promise<PhotoUploadResult> {
  const uploaded = await uploadFile(fetchImpl, file);
  if (!uploaded.ok) {
    const failure = writeFailureSchema.safeParse(uploaded.body);
    return { ok: false, failure: failure.success ? failure.data : UPLOAD_FAILURE };
  }
  const attachment = attachmentSchema.safeParse(uploaded.body);
  if (!attachment.success) {
    return { ok: false, failure: UPLOAD_FAILURE };
  }
  return { ok: true, photo: { id: attachment.data.attachmentId, name: attachment.data.name } };
}
