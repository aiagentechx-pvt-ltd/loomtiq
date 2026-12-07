import { describe, expect, it, vi } from 'vitest';
import { uploadFile } from './upload-file';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const ticket = {
  uploadId: 'u1',
  url: '/files/uploads/u1/content?token=t',
  method: 'PUT',
  headers: { 'x-test': '1' },
};
const completed = { attachmentId: 'a1', name: 'shot.png' };
const file = new File(['abc'], 'shot.png', { type: 'image/png' });

function fakeFetch(...answers: Response[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const answer of answers) {
    fetchImpl.mockResolvedValueOnce(answer);
  }
  return fetchImpl;
}

describe('upload file', () => {
  it('#192 TC1 runs the three steps and returns the completed upload', async () => {
    const fetchImpl = fakeFetch(
      json(201, { ['data']: ticket }),
      new Response(null, { status: 204 }),
      json(200, { ['data']: completed }),
    );

    const result = await uploadFile(fetchImpl, file);

    expect(result).toEqual({ ok: true, body: completed });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      '/files/uploads',
      ticket.url,
      '/files/uploads/u1/complete',
    ]);
    expect(fetchImpl.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({ method: 'PUT', headers: ticket.headers, body: file }),
    );
  });

  it('#192 TC2 reports the ticket step when the API refuses, with its failure body', async () => {
    const refusal = { code: 'WRITE-001', message: 'Too large.' };
    const fetchImpl = fakeFetch(json(400, refusal));

    expect(await uploadFile(fetchImpl, file)).toEqual({ ok: false, step: 'ticket', body: refusal });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('#192 TC3 reports the ticket step when the answer is not JSON', async () => {
    const fetchImpl = fakeFetch(new Response('<html>', { status: 200 }));

    expect(await uploadFile(fetchImpl, file)).toEqual({ ok: false, step: 'ticket', body: null });
  });

  it('#192 TC4 reports the ticket step when the ticket lacks a field', async () => {
    const fetchImpl = fakeFetch(
      json(201, { ['data']: { uploadId: 'u1', method: 'PUT', headers: {} } }),
    );

    const result = await uploadFile(fetchImpl, file);

    expect(result).toMatchObject({ ok: false, step: 'ticket' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('#192 TC5 reports the bytes step without completing when storage refuses', async () => {
    const fetchImpl = fakeFetch(
      json(201, { ['data']: ticket }),
      new Response(null, { status: 403 }),
    );

    expect(await uploadFile(fetchImpl, file)).toEqual({ ok: false, step: 'bytes', body: null });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('#192 TC6 reports the complete step when it is refused or unreadable', async () => {
    const refusal = { code: 'WRITE-001', message: 'The upload is not complete.' };
    const refused = fakeFetch(
      json(201, { ['data']: ticket }),
      new Response(null, { status: 204 }),
      json(400, refusal),
    );
    const unreadable = fakeFetch(
      json(201, { ['data']: ticket }),
      new Response(null, { status: 204 }),
      new Response('oops', { status: 200 }),
    );

    expect(await uploadFile(refused, file)).toEqual({ ok: false, step: 'complete', body: refusal });
    expect(await uploadFile(unreadable, file)).toEqual({ ok: false, step: 'complete', body: null });
  });
});
