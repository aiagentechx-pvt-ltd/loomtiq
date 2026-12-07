import { z } from 'zod';
import { attachmentSchema, uploadTicketSchema } from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { PhotoUploadResult } from './purchasing-read-api';

const UPLOAD_FAILURE = { code: 'FILE-UPLOAD', message: 'The photo was not stored.' };

async function readStep<T>(response: Response, schema: z.ZodType<T>) {
  const body: unknown = await response.json().catch(() => null);
  const envelope = z.object({ ['data']: schema }).safeParse(body);
  if (response.ok && envelope.success) {
    return { ok: true, payload: envelope.data.data } as const;
  }
  const failure = writeFailureSchema.safeParse(body);
  return { ok: false, failure: failure.success ? failure.data : UPLOAD_FAILURE } as const;
}

function postJson(fetchImpl: typeof fetch, path: string, body?: unknown): Promise<Response> {
  return fetchImpl(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The three upload steps of `platform/files`: request an upload, send the bytes, complete it. */
export async function uploadPhoto(file: File, fetchImpl: typeof fetch): Promise<PhotoUploadResult> {
  const started = await readStep(
    await postJson(fetchImpl, '/files/uploads', {
      name: file.name,
      contentType: file.type,
      size: file.size,
    }),
    uploadTicketSchema,
  );
  if (!started.ok) {
    return started;
  }
  // The URL is used as given: our own `/files` route, or Azure or S3. A token in the URL
  // authorises the bytes, so `same-origin` sends our cookies only to our own route.
  const stored = await fetchImpl(started.payload.url, {
    method: started.payload.method,
    headers: started.payload.headers,
    body: file,
    credentials: 'same-origin',
  });
  if (!stored.ok) {
    return { ok: false, failure: UPLOAD_FAILURE };
  }
  const completed = await readStep(
    await postJson(fetchImpl, `/files/uploads/${encodeURIComponent(started.payload.uploadId)}/complete`),
    attachmentSchema,
  );
  if (!completed.ok) {
    return completed;
  }
  return { ok: true, photo: { id: completed.payload.attachmentId, name: completed.payload.name } };
}
