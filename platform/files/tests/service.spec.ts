import {
  buildObjectKey,
  buildPrefix,
  FileNotAvailableError,
  FileNotFoundError,
  FileService,
  InMemoryFileRepository,
  InMemoryObjectStorage,
  parseObjectKey,
  UploadRejectedError,
  type ScanHook,
  type ScanVerdict,
} from '../src';

const policy = { allowedContentTypes: ['application/pdf', 'image/*'], maxSizeBytes: 1000, urlExpirySeconds: 120 };
const PDF = new Uint8Array(10).fill(7);

function setup(verdict: ScanVerdict = { verdict: 'clean' }) {
  const storage = new InMemoryObjectStorage(() => new Date('2026-01-01T00:00:00Z'));
  const files = new InMemoryFileRepository();
  const scans: string[] = [];
  const scanHook: ScanHook = {
    scan: async (r) => {
      scans.push(r.fileId);
      return verdict;
    },
  };
  let n = 0;
  const service = new FileService({ storage, presigner: storage, files, scanHook, policy, newId: () => `f${++n}` });
  return { storage, files, scans, service };
}

async function uploadTo(storage: InMemoryObjectStorage, tenantId: string, key: string, body = PDF, type = 'application/pdf') {
  await storage.put(parseObjectKey(key, tenantId), body, { contentType: type });
}

describe('FileService upload flow', () => {
  it('keeps a file pending until the scan passes, then allows download', async () => {
    const { service, storage } = setup();
    const { file, upload } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    expect(file.status).toBe('pending');
    expect(file.key).toBe('t1/f1.pdf');
    expect(upload.method).toBe('PUT');
    expect(upload.expiresAt.toISOString()).toBe('2026-01-01T00:02:00.000Z');
    await expect(service.getDownload('t1', file.id)).rejects.toBeInstanceOf(FileNotAvailableError);

    await uploadTo(storage, 't1', file.key);
    const done = await service.completeUpload('t1', file.id);
    expect(done.status).toBe('available');
    expect((await service.getDownload('t1', file.id)).method).toBe('GET');
  });

  it('stays pending when nothing has been uploaded yet', async () => {
    const { service, scans } = setup();
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    expect((await service.completeUpload('t1', file.id)).status).toBe('pending');
    expect(scans).toEqual([]);
  });

  it('rejects an infected file and deletes the object', async () => {
    const { service, storage } = setup({ verdict: 'infected', reason: 'test signature' });
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    await uploadTo(storage, 't1', file.key);
    const done = await service.completeUpload('t1', file.id);
    expect(done).toMatchObject({ status: 'rejected', rejectionReason: 'test signature' });
    expect(await storage.head(parseObjectKey(file.key, 't1'))).toBeNull();
  });

  it('stays pending when the scanner errors, so the call can be repeated', async () => {
    const { service, storage } = setup({ verdict: 'error', reason: 'scanner down' });
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    await uploadTo(storage, 't1', file.key);
    expect((await service.completeUpload('t1', file.id)).status).toBe('pending');
    expect(await storage.head(parseObjectKey(file.key, 't1'))).not.toBeNull();
  });

  it('rejects an object whose size differs from the declaration', async () => {
    const { service, storage, scans } = setup();
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    await uploadTo(storage, 't1', file.key, new Uint8Array(11));
    expect((await service.completeUpload('t1', file.id)).status).toBe('rejected');
    expect(scans).toEqual([]);
  });

  it('rejects an object whose content type differs from the declaration', async () => {
    const { service, storage } = setup();
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    await uploadTo(storage, 't1', file.key, PDF, 'text/html');
    expect((await service.completeUpload('t1', file.id)).status).toBe('rejected');
  });

  it('enforces the content-type allow-list and the size limit up front', async () => {
    const { service } = setup();
    await expect(service.requestUpload('t1', { fileName: 'a.exe', contentType: 'application/x-msdownload', size: 10 })).rejects.toMatchObject({
      code: 'content_type_not_allowed',
    });
    await expect(service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 1001 })).rejects.toMatchObject({
      code: 'too_large',
    });
    await expect(service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 0 })).rejects.toBeInstanceOf(
      UploadRejectedError,
    );
    await expect(service.requestUpload('t1', { fileName: 'a.png', contentType: 'IMAGE/PNG; charset=x', size: 5 })).resolves.toBeDefined();
  });

  it('caps the URL lifetime at 15 minutes', async () => {
    const storage = new InMemoryObjectStorage();
    const service = new FileService({
      storage,
      presigner: storage,
      files: new InMemoryFileRepository(),
      scanHook: { scan: async () => ({ verdict: 'clean' }) },
      policy: { ...policy, urlExpirySeconds: 86_400 },
    });
    const { upload } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    expect(upload.url).toContain('expires=900');
  });

  it('uploads bytes from the server through the same scan', async () => {
    const { service, scans } = setup();
    const file = await service.uploadBytes('t1', { fileName: 'r.pdf', contentType: 'application/pdf', size: 0, body: PDF });
    expect(file.status).toBe('available');
    expect(scans).toEqual([file.id]);
  });

  it('never shows one tenant the files of another', async () => {
    const { service } = setup();
    const { file } = await service.requestUpload('t1', { fileName: 'a.pdf', contentType: 'application/pdf', size: 10 });
    await expect(service.get('t2', file.id)).rejects.toBeInstanceOf(FileNotFoundError);
    await expect(service.getDownload('t2', file.id)).rejects.toBeInstanceOf(FileNotFoundError);
  });
});

describe('InMemoryObjectStorage', () => {
  it('lists by tenant prefix with paging and isolates tenants', async () => {
    const storage = new InMemoryObjectStorage();
    for (const [t, f] of [['t1', 'a'], ['t1', 'b'], ['t1', 'c'], ['t10', 'a']] as const) {
      await storage.put(buildObjectKey({ tenantId: t, fileId: f }), PDF, { contentType: 'application/pdf' });
    }
    const first = await storage.list(buildPrefix('t1'), { limit: 2 });
    expect(first.keys).toEqual(['t1/a', 't1/b']);
    const second = await storage.list(buildPrefix('t1'), { limit: 2, cursor: first.nextCursor });
    expect(second).toEqual({ keys: ['t1/c'] });
  });

  it('returns null for a missing object and copies bytes', async () => {
    const storage = new InMemoryObjectStorage();
    const key = buildObjectKey({ tenantId: 't1', fileId: 'x' });
    expect(await storage.get(key)).toBeNull();
    const body = new Uint8Array([1, 2]);
    await storage.put(key, body, { contentType: 'application/pdf' });
    body[0] = 9;
    expect((await storage.get(key))?.body[0]).toBe(1);
    await storage.delete(key);
    expect(await storage.head(key)).toBeNull();
  });
});
