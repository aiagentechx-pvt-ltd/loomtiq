import { S3Client } from '@aws-sdk/client-s3';
import { buildObjectKey, buildPrefix, createS3Storage, S3ObjectStorage } from '../src';

const key = buildObjectKey({ tenantId: 't1', folders: ['docs'], fileId: 'f1', fileName: 'a.pdf' });

function stubClient(responses: Array<unknown | Error>) {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  const client = {
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ name: command.constructor.name, input: command.input });
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  } as unknown as S3Client;
  return { client, sent };
}

describe('S3ObjectStorage commands (stubbed client, no network)', () => {
  it('puts, heads and deletes using the tenant-prefixed key', async () => {
    const { client, sent } = stubClient([{}, { ContentLength: 3, ContentType: 'application/pdf', ETag: '"e"' }, {}]);
    const s3 = new S3ObjectStorage(client, 'bucket-1');
    await s3.put(key, new Uint8Array(3), { contentType: 'application/pdf' });
    expect(await s3.head(key)).toEqual({ size: 3, contentType: 'application/pdf', etag: '"e"' });
    await s3.delete(key);
    expect(sent.map((s) => [s.name, s.input.Bucket, s.input.Key])).toEqual([
      ['PutObjectCommand', 'bucket-1', 't1/docs/f1.pdf'],
      ['HeadObjectCommand', 'bucket-1', 't1/docs/f1.pdf'],
      ['DeleteObjectCommand', 'bucket-1', 't1/docs/f1.pdf'],
    ]);
  });

  it('maps a missing object to null and rethrows other errors', async () => {
    const notFound = Object.assign(new Error('x'), { name: 'NotFound' });
    const denied = Object.assign(new Error('denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });
    const { client } = stubClient([notFound, notFound, denied]);
    const s3 = new S3ObjectStorage(client, 'b');
    expect(await s3.head(key)).toBeNull();
    expect(await s3.get(key)).toBeNull();
    await expect(s3.head(key)).rejects.toThrow('denied');
  });

  it('reads a body and lists with a continuation token', async () => {
    const { client, sent } = stubClient([
      { Body: { transformToByteArray: async () => new Uint8Array([1, 2]) }, ContentType: 'application/pdf' },
      { Contents: [{ Key: 't1/a' }, { Key: 't1/b' }], NextContinuationToken: 'tok' },
    ]);
    const s3 = new S3ObjectStorage(client, 'b');
    expect((await s3.get(key))?.size).toBe(2);
    expect(await s3.list(buildPrefix('t1'), { limit: 2 })).toEqual({ keys: ['t1/a', 't1/b'], nextCursor: 'tok' });
    expect(sent[1]?.input).toMatchObject({ Prefix: 't1/', MaxKeys: 2 });
  });
});

describe('S3ObjectStorage pre-signing (local signing only)', () => {
  const s3 = createS3Storage({
    bucket: 'demo-bucket',
    region: 'us-east-1',
    endpoint: 'https://storage.example.test',
    credentials: { accessKeyId: 'test-access', secretAccessKey: 'test-secret' },
  });

  it('signs an upload for the exact type and length with a short expiry', async () => {
    const req = await s3.presignUpload({ key, contentType: 'application/pdf', contentLength: 42, expiresInSeconds: 300 });
    const url = new URL(req.url);
    expect(url.origin).toBe('https://storage.example.test');
    expect(url.pathname).toBe('/demo-bucket/t1/docs/f1.pdf');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    const signed = url.searchParams.get('X-Amz-SignedHeaders') ?? '';
    expect(signed).toContain('content-type');
    expect(signed).toContain('content-length');
    expect(req.headers).toEqual({ 'content-type': 'application/pdf', 'content-length': '42' });
  });

  it('signs a download with a safe file name', async () => {
    const req = await s3.presignDownload({ key, expiresInSeconds: 60, downloadName: 'a"b.pdf' });
    const url = new URL(req.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment; filename="a_b.pdf"');
  });
});
