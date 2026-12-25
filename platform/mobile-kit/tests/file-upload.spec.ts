import { z } from 'zod';
import { FieldApiError, createFieldApi } from '../src/api/field-api';
import { FILE_TOO_LARGE_CODE, UPLOAD_TIMEOUT_MS } from '../src/api/file-upload';

const API = 'https://api.example.test';
const STORE = 'https://store.example.test/bucket/photo?signature=abc';
const PERSON_TOKEN = 'secret-token-value';
const UPLOAD_TOKEN = 'upload-token-value';
const rules = { maxBytes: 8, schema: z.object({ attachmentId: z.string() }) };

interface SentRequest {
  method: string;
  url: string;
  init: RequestInit | undefined;
}
type Answer = () => Promise<Response>;

const answer = (status: number, body: unknown): Answer => {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
};
const done = (uploadId: string) => answer(200, { ['data']: { attachmentId: uploadId } });
const refused = (status: number, code: string) => answer(status, { code, message: 'Refused.' });
const stored: Answer = () => Promise.resolve(new Response(null, { status: 204 }));
const lost: Answer = () => Promise.reject(new TypeError('Network request failed'));

const newPhoto = (size = 3) => ({
  name: 'photo.jpg',
  contentType: 'image/jpeg',
  bytes: new Uint8Array(size),
});

interface FileServer {
  /** The answers to the bytes and to complete, in order. After the last one they succeed. */
  bytes?: Answer[];
  completes?: Answer[];
  /** Where the ticket sends the bytes: our own API unless this is given. */
  storeUrl?: string;
}

/** The files routes: tickets number their uploads `upload-1`, `upload-2`, and so on. */
function fileServer({ bytes = [], completes = [], storeUrl }: FileServer = {}) {
  const requests: SentRequest[] = [];
  let tickets = 0;
  const fetchImpl: typeof fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    requests.push({ method, url, init });
    if (method === 'PUT') return (bytes.shift() ?? stored)();
    if (url.endsWith('/complete')) {
      return (completes.shift() ?? done(url.split('/').at(-2) ?? ''))();
    }
    tickets += 1;
    // As the API sends it: without the version its routes are served under.
    const ownUrl = `/files/uploads/upload-${tickets}/content?token=${UPLOAD_TOKEN}`;
    return answer(200, {
      ['data']: {
        uploadId: `upload-${tickets}`,
        url: storeUrl ?? ownUrl,
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
      },
    })();
  };
  const accessToken = () => Promise.resolve(PERSON_TOKEN);
  return { requests, api: createFieldApi({ apiBaseUrl: API, accessToken, fetchImpl }) };
}

async function failureOf(promise: Promise<unknown>): Promise<FieldApiError> {
  const caught: unknown = await promise.catch((error: unknown) => error);
  if (!(caught instanceof FieldApiError)) throw new Error('Expected a FieldApiError.');
  return caught;
}

const steps = (requests: readonly SentRequest[]) =>
  requests.map(({ method, url }) => `${method} ${new URL(url).pathname}`);
const sentTo = (requests: readonly SentRequest[], method: string) =>
  requests.find((request) => request.method === method);
const authorizationOf = (request: SentRequest | undefined) =>
  new Headers(request?.init?.headers).get('authorization');

describe('file upload', () => {
  it('#1778 TC1 sends a photo in three steps and returns its file id', async () => {
    const { requests, api } = fileServer();
    const photo = newPhoto();
    expect(await api.upload(photo, rules)).toEqual({ attachmentId: 'upload-1' });
    expect(steps(requests)).toEqual([
      'POST /v1/files/uploads',
      'PUT /v1/files/uploads/upload-1/content',
      'POST /v1/files/uploads/upload-1/complete',
    ]);
    expect(requests[0]?.init?.body).toBe(
      JSON.stringify({ name: 'photo.jpg', contentType: 'image/jpeg', size: 3 }),
    );
    const bytesSent = sentTo(requests, 'PUT');
    expect(bytesSent?.init?.body).toBe(photo.bytes);
    expect(new Headers(bytesSent?.init?.headers).get('content-type')).toBe('image/jpeg');
    expect(authorizationOf(bytesSent)).toBe(`Bearer ${PERSON_TOKEN}`);
  });

  it('#1778 TC3 uploads once when the answer to complete was lost', async () => {
    const { requests, api } = fileServer({ completes: [lost] });
    const photo = newPhoto();
    expect((await failureOf(api.upload(photo, rules))).kind).toBe('unreachable');
    expect(await api.upload(photo, rules)).toEqual({ attachmentId: 'upload-1' });
    expect(steps(requests).slice(3)).toEqual(['POST /v1/files/uploads/upload-1/complete']);
  });

  it('#1778 TC3 uploads once when the answer to the bytes was lost', async () => {
    const { requests, api } = fileServer({ bytes: [lost] });
    const photo = newPhoto();
    expect((await failureOf(api.upload(photo, rules))).kind).toBe('unreachable');
    expect(await api.upload(photo, rules)).toEqual({ attachmentId: 'upload-1' });
    expect(steps(requests).slice(2)).toEqual(['POST /v1/files/uploads/upload-1/complete']);
  });

  it.each([400, 404])(
    '#1778 TC3 starts again when the bytes never arrived and complete answers %i',
    async (status) => {
      const { requests, api } = fileServer({
        bytes: [lost],
        completes: [refused(status, 'WRITE-001')],
      });
      const photo = newPhoto();
      await failureOf(api.upload(photo, rules));
      expect(await api.upload(photo, rules)).toEqual({ attachmentId: 'upload-2' });
      expect(steps(requests).slice(3)).toEqual([
        'POST /v1/files/uploads',
        'PUT /v1/files/uploads/upload-2/content',
        'POST /v1/files/uploads/upload-2/complete',
      ]);
    },
  );

  it.each([409, 500])(
    '#1778 TC3 keeps the upload when an earlier complete is still running and this one answers %i',
    async (status) => {
      const { api } = fileServer({ completes: [lost, refused(status, 'WRITE-003')] });
      const photo = newPhoto();
      await failureOf(api.upload(photo, rules));
      expect((await failureOf(api.upload(photo, rules))).status).toBe(status);
      expect(await api.upload(photo, rules)).toEqual({ attachmentId: 'upload-1' });
    },
  );

  it('#1778 TC4 refuses a photo that is too large before the upload, naming the limit', async () => {
    const { requests, api } = fileServer();
    const error = await failureOf(api.upload(newPhoto(9), rules));
    expect(error).toMatchObject({ kind: 'refused', code: FILE_TOO_LARGE_CODE });
    expect(error.message).toContain('8 bytes');
    expect(requests).toHaveLength(0);
  });

  it('#1778 TC4 takes a photo of exactly the limit', async () => {
    const { api } = fileServer();
    expect(await api.upload(newPhoto(8), rules)).toEqual({ attachmentId: 'upload-1' });
  });

  it('#1778 sends the bytes to a file store without the token of the person', async () => {
    const { requests, api } = fileServer({ storeUrl: STORE });
    await api.upload(newPhoto(), rules);
    const bytesSent = sentTo(requests, 'PUT');
    expect(bytesSent?.url).toBe(STORE);
    expect(authorizationOf(bytesSent)).toBeNull();
    expect(bytesSent?.init?.credentials).toBe('omit');
  });

  it.each([
    ['refuses', () => Promise.resolve(new Response(null, { status: 403 }))],
    ['cannot be reached', lost],
  ])(
    '#1778 a file store that %s is a failed upload, not a missing permission or network',
    async (_, bytes) => {
      const { api } = fileServer({ storeUrl: STORE, bytes: [bytes] });
      expect((await failureOf(api.upload(newPhoto(), rules))).kind).toBe('failed');
    },
  );

  it.each([
    ['is lost', lost],
    ['is a refusal', refused(400, 'WRITE-001')],
  ])('#1778 no error names the token of the upload when the answer %s', async (_, bytes) => {
    const { api } = fileServer({ bytes: [bytes] });
    expect((await failureOf(api.upload(newPhoto(), rules))).message).not.toContain(UPLOAD_TOKEN);
  });

  describe('time limit', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each([
      ['our own API', undefined, 'unreachable'],
      ['a file store', STORE, 'failed'],
    ])(
      '#1778 gives up on bytes that %s never answers after the upload limit',
      async (_, storeUrl, kind) => {
        const { requests, api } = fileServer({
          storeUrl,
          bytes: [() => new Promise(() => undefined)],
        });
        const failure = failureOf(api.upload(newPhoto(), rules));
        await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
        expect((await failure).kind).toBe(kind);
        expect(sentTo(requests, 'PUT')?.init?.signal?.aborted).toBe(true);
      },
    );
  });
});
