import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LocalObjectStorage,
  LocalPathError,
  LocalUploadError,
  buildPrefix,
  parseObjectKey,
  type ObjectKey,
  type UploadBody,
} from '../src';

const tenantId = '0198a0a0-0000-7000-8000-000000000001';
const otherTenant = '0198a0a0-0000-7000-8000-000000000002';
const userId = '0198a0a0-0000-7000-8000-0000000000aa';
const uploadId = '0198a0a0-0000-7000-8000-0000000000bb';
const key = parseObjectKey(`${tenantId}/attachments/${uploadId}.pdf`, tenantId);
const signingKey = new Uint8Array(32).fill(7);
const owner = { tenantId, userId };

let root: string;
let clock: Date;

function storage(): LocalObjectStorage {
  return new LocalObjectStorage({ root, signingKey, now: () => clock });
}

async function* chunks(...parts: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const part of parts) yield part;
}

function body(size: number, overrides: Partial<UploadBody> = {}): UploadBody {
  return {
    contentLength: String(size),
    contentType: 'application/pdf',
    stream: chunks(new Uint8Array(size).fill(1)),
    ...overrides,
  };
}

async function ticket(local = storage(), size = 12) {
  const signed = await local.presignUpload({
    key,
    contentType: 'application/pdf',
    contentLength: size,
    expiresInSeconds: 600,
    upload: { id: uploadId, tenantId, userId },
  });
  return {
    url: signed.url,
    token: new URL(signed.url, 'http://x').searchParams.get('token') ?? '',
  };
}

async function rejection(promise: Promise<unknown>): Promise<LocalUploadError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(LocalUploadError);
  return error as LocalUploadError;
}

describe('LocalObjectStorage', () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'loomtiq-files-'));
    clock = new Date('2026-11-22T10:00:00.000Z');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe('objects', () => {
    it('stores, reads, heads, lists and deletes, keeping the content type', async () => {
      const local = storage();
      await local.put(key, new Uint8Array([1, 2, 3]), { contentType: 'application/pdf' });
      expect(await local.head(key)).toEqual({ size: 3, contentType: 'application/pdf' });
      expect(Array.from((await local.get(key))?.body ?? [])).toEqual([1, 2, 3]);
      expect((await local.list(buildPrefix(tenantId))).keys).toEqual([key]);
      expect((await local.list(buildPrefix(otherTenant))).keys).toEqual([]);
      await local.delete(key);
      expect(await local.head(key)).toBeNull();
      expect(await local.get(key)).toBeNull();
      await local.delete(key);
    });

    it('answers null for an object that is not there', async () => {
      expect(await storage().head(key)).toBeNull();
    });
  });

  describe('path containment', () => {
    it.each([
      '../outside',
      'a/../../outside',
      `${tenantId}/../../outside`,
      '/etc/passwd',
      'C:/Windows/win.ini',
      'a\\..\\outside',
      '',
      'a\0b',
      '.meta/x',
      '.tmp/x',
      '.used/x',
      '.',
    ])('refuses the key %j', (bad) => {
      expect(() => storage().resolvePath(bad)).toThrow(LocalPathError);
    });

    it('refuses to write or read a key that escapes, even when it is cast to a key', async () => {
      const local = storage();
      const escape = '../escaped.pdf' as ObjectKey;
      await expect(
        local.put(escape, new Uint8Array(1), { contentType: 'application/pdf' }),
      ).rejects.toBeInstanceOf(LocalPathError);
      await expect(local.get('/etc/passwd' as ObjectKey)).rejects.toBeInstanceOf(LocalPathError);
      await expect(stat(join(root, '..', 'escaped.pdf'))).rejects.toThrow();
    });

    it('keeps a tenant key inside the tenant folder', () => {
      expect(storage().resolvePath(key).startsWith(join(root, tenantId))).toBe(true);
    });
  });

  describe('upload tokens', () => {
    it('makes a relative URL for the upload route, with the content type and length to send', async () => {
      const signed = await storage().presignUpload({
        key,
        contentType: 'application/pdf',
        contentLength: 12,
        expiresInSeconds: 600,
        upload: { id: uploadId, tenantId, userId },
      });
      expect(signed.url.startsWith(`/files/uploads/${uploadId}/content?token=`)).toBe(true);
      expect(signed.method).toBe('PUT');
      expect(signed.headers).toEqual({ 'content-type': 'application/pdf', 'content-length': '12' });
      expect(signed.expiresAt.toISOString()).toBe('2026-11-22T10:10:00.000Z');
    });

    it('stores the file once a valid upload is received', async () => {
      const local = storage();
      const { token } = await ticket(local);
      await local.receiveUpload(token, uploadId, body(12), owner);
      expect(await local.head(key)).toEqual({ size: 12, contentType: 'application/pdf' });
      expect(await readdir(join(root, '.tmp'))).toEqual([]);
    });

    it('refuses a token that was changed, signed by another key, or is not a token', async () => {
      const local = storage();
      const { token } = await ticket(local);
      const [payload, mac] = token.split('.');
      const forged = Buffer.from(
        JSON.stringify({
          ...JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()),
          size: 99,
        }),
      ).toString('base64url');
      for (const bad of [
        `${forged}.${mac}`,
        `${payload}.${'A'.repeat(43)}`,
        'nonsense',
        '',
        `${token}.x`,
      ]) {
        expect((await rejection(local.receiveUpload(bad, uploadId, body(12), owner))).reason).toBe(
          'token_invalid',
        );
      }
      const other = new LocalObjectStorage({
        root,
        signingKey: new Uint8Array(32).fill(9),
        now: () => clock,
      });
      expect((await rejection(other.receiveUpload(token, uploadId, body(12), owner))).reason).toBe(
        'token_invalid',
      );
      expect(await local.head(key)).toBeNull();
    });

    it('refuses an expired token', async () => {
      const local = storage();
      const { token } = await ticket(local);
      clock = new Date('2026-11-22T10:10:01.000Z');
      expect((await rejection(local.receiveUpload(token, uploadId, body(12), owner))).reason).toBe(
        'token_expired',
      );
      expect(await local.head(key)).toBeNull();
    });

    it('refuses a token used a second time, even from a second storage object on the same root', async () => {
      const local = storage();
      const { token } = await ticket(local);
      await local.receiveUpload(token, uploadId, body(12), owner);
      expect((await rejection(local.receiveUpload(token, uploadId, body(12), owner))).reason).toBe(
        'token_used',
      );
      expect(
        (await rejection(storage().receiveUpload(token, uploadId, body(12), owner))).reason,
      ).toBe('token_used');
    });

    it('lets only one of two concurrent uploads with the same token win', async () => {
      const local = storage();
      const { token } = await ticket(local);
      const results = await Promise.allSettled([
        local.receiveUpload(token, uploadId, body(12), owner),
        local.receiveUpload(token, uploadId, body(12), owner),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it.each([
      ['another user', { tenantId, userId: '0198a0a0-0000-7000-8000-0000000000cc' }, uploadId],
      ['another tenant', { tenantId: otherTenant, userId }, uploadId],
      ['another upload id', owner, '0198a0a0-0000-7000-8000-0000000000dd'],
      ['a path-like upload id', owner, '../../outside'],
    ])('refuses the token for %s', async (_name, caller, id) => {
      const local = storage();
      const { token } = await ticket(local);
      expect((await rejection(local.receiveUpload(token, id, body(12), caller))).reason).toBe(
        'token_mismatch',
      );
      expect(await local.head(key)).toBeNull();
    });

    it('refuses a Content-Length that is missing or not the declared size, without spending the token', async () => {
      const local = storage();
      const { token } = await ticket(local);
      for (const contentLength of [undefined, '13', '11', 'abc', '12abc']) {
        expect(
          (
            await rejection(
              local.receiveUpload(token, uploadId, body(12, { contentLength }), owner),
            )
          ).reason,
        ).toBe('content_length');
      }
      await local.receiveUpload(token, uploadId, body(12), owner);
    });

    it('refuses a Content-Type that is not the declared type', async () => {
      const local = storage();
      const { token } = await ticket(local);
      for (const contentType of [undefined, 'image/png', 'text/html']) {
        expect(
          (await rejection(local.receiveUpload(token, uploadId, body(12, { contentType }), owner)))
            .reason,
        ).toBe('content_type');
      }
      await local.receiveUpload(
        token,
        uploadId,
        body(12, { contentType: 'application/pdf; charset=binary' }),
        owner,
      );
    });

    it('stops reading past the declared size and leaves no file or temp file', async () => {
      const local = storage();
      const { token } = await ticket(local);
      const big = body(12, { stream: chunks(new Uint8Array(8), new Uint8Array(8)) });
      expect((await rejection(local.receiveUpload(token, uploadId, big, owner))).reason).toBe(
        'too_large',
      );
      expect(await local.head(key)).toBeNull();
      expect(await readdir(join(root, '.tmp'))).toEqual([]);
    });

    it('refuses a body shorter than declared and leaves no file', async () => {
      const local = storage();
      const { token } = await ticket(local);
      const short = body(12, { stream: chunks(new Uint8Array(5)) });
      expect((await rejection(local.receiveUpload(token, uploadId, short, owner))).reason).toBe(
        'incomplete',
      );
      expect(await local.head(key)).toBeNull();
      expect(await readdir(join(root, '.tmp'))).toEqual([]);
    });

    it('never shows a partial file while the body is still arriving', async () => {
      const local = storage();
      const { token } = await ticket(local);
      let seenDuring: unknown = 'unset';
      async function* slow(): AsyncGenerator<Uint8Array> {
        yield new Uint8Array(6);
        seenDuring = await local.head(key);
        yield new Uint8Array(6);
      }
      await local.receiveUpload(token, uploadId, body(12, { stream: slow() }), owner);
      expect(seenDuring).toBeNull();
      expect((await local.head(key))?.size).toBe(12);
    });

    it('refuses a size above the adapter limit whatever the token says', async () => {
      const local = new LocalObjectStorage({
        root,
        signingKey,
        now: () => clock,
        maxUploadBytes: 10,
      });
      const { token } = await ticket(local, 12);
      expect((await rejection(local.receiveUpload(token, uploadId, body(12), owner))).reason).toBe(
        'too_large',
      );
    });
  });

  describe('download tokens', () => {
    it('makes a signed relative path and verifies it', async () => {
      const local = storage();
      const signed = await local.presignDownload({ key, expiresInSeconds: 300 });
      expect(signed.url.startsWith('/files/content?token=')).toBe(true);
      const token = new URL(signed.url, 'http://x').searchParams.get('token') ?? '';
      expect(local.verifyDownload(token)).toEqual({ key, tenantId });
    });

    it('does not accept an upload token as a download token', async () => {
      const local = storage();
      const { token } = await ticket(local);
      expect(() => local.verifyDownload(token)).toThrow(LocalUploadError);
    });
  });
});
