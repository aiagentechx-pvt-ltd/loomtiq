import { afterEach, vi } from 'vitest';
import { createHttpSupportApi, ticketAttachmentHref } from '@loomtiq/access/ui';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function started(url: string, headers: Record<string, string> = {}) {
  return json(201, {
    data: { uploadId: 'u1', url, method: 'PUT', headers, expiresAt: '2026-11-22T07:00:00.000Z' },
  });
}

function completed(): Response {
  return json(200, {
    data: { attachmentId: 'a1', name: 'shot.png', size: 3, contentType: 'image/png' },
  });
}

function shot(): File {
  return new File(['abc'], 'shot.png', { type: 'image/png' });
}

function stubFetch(...answers: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const answer of answers) {
    fetchMock.mockResolvedValueOnce(answer);
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('support upload client', () => {
  it('stores to our own relative URL, answered with 204, and completes', async () => {
    const fetchMock = stubFetch(
      started('/files/uploads/u1/content?token=t'),
      new Response(null, { status: 204 }),
      completed(),
    );
    const result = await createHttpSupportApi().uploadAttachment(shot());
    expect(result).toEqual({
      ok: true,
      data: { id: 'a1', name: 'shot.png', size: 3, contentType: 'image/png' },
    });
    const [startUrl, startInit] = fetchMock.mock.calls[0] ?? [];
    expect(startUrl).toBe('/files/uploads');
    expect(JSON.parse(String(startInit?.body))).toEqual({
      name: 'shot.png',
      contentType: 'image/png',
      size: 3,
    });
    const [putUrl, putInit] = fetchMock.mock.calls[1] ?? [];
    expect(putUrl).toBe('/files/uploads/u1/content?token=t');
    expect(putInit).toEqual(
      expect.objectContaining({ method: 'PUT', credentials: 'same-origin', headers: {} }),
    );
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/files/uploads/u1/complete');
  });

  it('passes an Azure URL and its headers through unchanged', async () => {
    const url = 'https://acct.blob.core.windows.net/files/u1?sv=2024&sig=x';
    const fetchMock = stubFetch(
      started(url, { 'x-ms-blob-type': 'BlockBlob' }),
      new Response(null, { status: 201 }),
      completed(),
    );
    expect((await createHttpSupportApi().uploadAttachment(shot())).ok).toBe(true);
    const [putUrl, putInit] = fetchMock.mock.calls[1] ?? [];
    expect(putUrl).toBe(url);
    expect(putInit?.headers).toEqual({ 'x-ms-blob-type': 'BlockBlob' });
  });

  it('passes an S3 pre-signed URL through unchanged', async () => {
    const url = 'https://bucket.s3.amazonaws.com/u1?X-Amz-Signature=x&X-Amz-Expires=900';
    const fetchMock = stubFetch(
      started(url, { 'content-type': 'image/png' }),
      new Response(null, { status: 200 }),
      completed(),
    );
    expect((await createHttpSupportApi().uploadAttachment(shot())).ok).toBe(true);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(url);
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({ 'content-type': 'image/png' });
  });

  it('fails without completing when storage refuses the bytes, as an expired URL does', async () => {
    const fetchMock = stubFetch(
      started('/files/uploads/u1/content?token=old'),
      new Response(null, { status: 403 }),
    );
    const result = await createHttpSupportApi().uploadAttachment(shot());
    expect(result.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails when the complete step is refused', async () => {
    stubFetch(
      started('/files/uploads/u1/content?token=t'),
      new Response(null, { status: 204 }),
      json(400, { code: 'WRITE-001', message: 'The upload is not complete.' }),
    );
    const result = await createHttpSupportApi().uploadAttachment(shot());
    expect(result).toEqual({
      ok: false,
      failure: expect.objectContaining({ code: 'WRITE-001' }) as unknown,
    });
  });

  it('fails when the upload cannot be started', async () => {
    const fetchMock = stubFetch(json(400, { code: 'WRITE-001', message: 'Too large.' }));
    expect((await createHttpSupportApi().uploadAttachment(shot())).ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('support ticket read', () => {
  it('reads one ticket by its id, with the session cookie', async () => {
    const fetchMock = stubFetch(json(200, { data: { id: 't 1', number: 'TKT26/1001/42' } }));
    const result = await createHttpSupportApi().getTicket('t 1');
    expect(fetchMock).toHaveBeenCalledWith('/support/tickets/t%201', {
      credentials: 'same-origin',
    });
    expect(result).toEqual({ ok: true, data: { id: 't 1', number: 'TKT26/1001/42' } });
  });

  it("returns someone else's ticket as the API's WRITE-002", async () => {
    stubFetch(json(404, { code: 'WRITE-002', message: 'Not found.' }));
    const result = await createHttpSupportApi().getTicket('t2');
    expect(result).toEqual({ ok: false, failure: expect.objectContaining({ code: 'WRITE-002' }) });
  });

  it('#1676 TC1 links an attachment under the version the API serves', () => {
    expect(ticketAttachmentHref('t/1', 'a/1')).toBe('/v1/support/tickets/t%2F1/attachments/a%2F1');
  });
});

describe('support ticket raise', () => {
  const body = {
    module: 'workforce',
    category: 'application-issue' as const,
    description: 'The leave form fails on save.',
    priority: 'medium' as const,
    attachmentIds: [],
  };

  it('sends the screen request id as X-Request-Id', async () => {
    const fetchMock = stubFetch(json(201, { data: { id: 't1' } }));
    await createHttpSupportApi().createTicket(body, { requestId: 'req-42' });
    expect(fetchMock).toHaveBeenCalledWith('/support/tickets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'X-Request-Id': 'req-42' },
      body: JSON.stringify(body),
    });
  });

  it('sends no X-Request-Id when the screen has none', async () => {
    const fetchMock = stubFetch(json(201, { data: { id: 't1' } }));
    await createHttpSupportApi().createTicket(body);
    expect(fetchMock).toHaveBeenCalledWith('/support/tickets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  });
});
