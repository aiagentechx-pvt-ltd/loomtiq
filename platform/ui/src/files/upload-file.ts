import { z } from 'zod';

const uploadTicketEnvelope = z.object({
  ['data']: z.object({
    uploadId: z.string(),
    url: z.string().min(1),
    method: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
});

export type UploadStep = 'ticket' | 'bytes' | 'complete';

/** `body` is the failed step's JSON, or null when that step sent none or it was unreadable. */
export type UploadFileResult =
  { ok: true; body: unknown } | { ok: false; step: UploadStep; body: unknown };

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function postJson(fetchImpl: typeof fetch, path: string, body?: unknown): Promise<Response> {
  return fetchImpl(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/**
 * The three upload steps of `platform/files`: ask for an upload ticket, send the bytes, complete.
 * Returns the completed upload's `data` unparsed; the caller parses it and words its own failures.
 */
export async function uploadFile(fetchImpl: typeof fetch, file: File): Promise<UploadFileResult> {
  const ticketResponse = await postJson(fetchImpl, '/files/uploads', {
    name: file.name,
    contentType: file.type,
    size: file.size,
  });
  const ticketBody = await readJson(ticketResponse);
  const ticket = uploadTicketEnvelope.safeParse(ticketBody);
  if (!ticketResponse.ok || !ticket.success) {
    return { ok: false, step: 'ticket', body: ticketBody };
  }
  const { uploadId, url, method, headers } = ticket.data['data'];
  // The URL is used as given: our own `/files` route, or Azure or S3. A token in the URL
  // authorises the bytes, so `same-origin` sends our cookies only to our own route.
  const stored = await fetchImpl(url, { method, headers, body: file, credentials: 'same-origin' });
  if (!stored.ok) {
    return { ok: false, step: 'bytes', body: null };
  }
  const completeResponse = await postJson(
    fetchImpl,
    `/files/uploads/${encodeURIComponent(uploadId)}/complete`,
  );
  const completeBody = await readJson(completeResponse);
  const completed = z.object({ ['data']: z.unknown() }).safeParse(completeBody);
  if (!completeResponse.ok || !completed.success || completed.data['data'] === undefined) {
    return { ok: false, step: 'complete', body: completeBody };
  }
  return { ok: true, body: completed.data['data'] };
}
