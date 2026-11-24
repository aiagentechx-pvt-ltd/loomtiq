import { createAzureStorage } from '../src';
import { parseObjectKey } from '../src/keys';

const tenantId = '0198a0a0-0000-7000-8000-000000000001';
const key = parseObjectKey(
  `${tenantId}/attachments/0198a0a0-0000-7000-8000-0000000000bb.pdf`,
  tenantId,
);

describe('AzureObjectStorage SAS', () => {
  const azure = createAzureStorage({
    account: 'loomtiqfiles',
    container: 'uploads',
    accountKey: Buffer.from('not-a-real-account-key').toString('base64'),
  });

  it('signs a create-and-write PUT for this one blob, with the headers Put Blob needs', async () => {
    const request = await azure.presignUpload({
      key,
      contentType: 'application/pdf',
      contentLength: 12,
      expiresInSeconds: 600,
    });
    const url = new URL(request.url);
    expect(url.origin).toBe('https://loomtiqfiles.blob.core.windows.net');
    expect(url.pathname).toBe(`/uploads/${key}`);
    expect(url.searchParams.get('sp')).toBe('cw');
    expect(url.searchParams.get('spr')).toBe('https');
    expect(url.searchParams.get('sr')).toBe('b');
    expect(url.searchParams.get('sig')).toBeTruthy();
    expect(new Date(url.searchParams.get('se') ?? '').getTime() - Date.now()).toBeLessThanOrEqual(
      600_000,
    );
    expect(request.method).toBe('PUT');
    expect(request.headers).toEqual({
      'x-ms-blob-type': 'BlockBlob',
      'content-type': 'application/pdf',
    });
  });

  it('expires at the requested time', async () => {
    const at = new Date('2026-11-22T10:00:00.000Z');
    const timed = createAzureStorage({
      account: 'loomtiqfiles',
      container: 'uploads',
      accountKey: Buffer.from('k').toString('base64'),
    });
    const request = await timed.presignUpload({
      key,
      contentType: 'text/plain',
      contentLength: 1,
      expiresInSeconds: 600,
    });
    expect(request.expiresAt.getTime()).toBeGreaterThan(at.getTime());
    // A SAS carries whole seconds.
    const signed = new Date(new URL(request.url).searchParams.get('se') ?? '').getTime();
    expect(signed).toBe(Math.floor(request.expiresAt.getTime() / 1000) * 1000);
  });

  it('signs a read-only GET with a download name', async () => {
    const request = await azure.presignDownload({
      key,
      expiresInSeconds: 300,
      downloadName: 'my invoice.pdf',
    });
    const url = new URL(request.url);
    expect(url.searchParams.get('sp')).toBe('r');
    expect(url.searchParams.get('rscd')).toBe('attachment; filename="my_invoice.pdf"');
    expect(request.method).toBe('GET');
  });

  it('signs differently for a different key', async () => {
    const a = await azure.presignDownload({ key, expiresInSeconds: 300 });
    const other = parseObjectKey(
      `${tenantId}/attachments/0198a0a0-0000-7000-8000-0000000000cc.pdf`,
      tenantId,
    );
    const b = await azure.presignDownload({ key: other, expiresInSeconds: 300 });
    expect(new URL(a.url).searchParams.get('sig')).not.toBe(new URL(b.url).searchParams.get('sig'));
  });
});
