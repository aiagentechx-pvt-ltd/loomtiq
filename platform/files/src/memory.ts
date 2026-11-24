import type { ObjectKey } from './keys';
import type {
  FilePatch,
  FileRecord,
  FileRepository,
  FileStatus,
  ListPage,
  ObjectHead,
  ObjectPresigner,
  ObjectStorage,
  PresignDownloadInput,
  PresignedRequest,
  PresignUploadInput,
  PutOptions,
  StoredObject,
} from './ports';

/** Object storage held in memory, for tests and local development. Also issues fake pre-signed URLs. */
export class InMemoryObjectStorage implements ObjectStorage, ObjectPresigner {
  private readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  async put(key: ObjectKey, body: Uint8Array, options: PutOptions): Promise<void> {
    this.objects.set(key, { body: body.slice(), contentType: options.contentType });
  }

  async get(key: ObjectKey): Promise<StoredObject | null> {
    const found = this.objects.get(key);
    return found ? { body: found.body.slice(), size: found.body.length, contentType: found.contentType } : null;
  }

  async head(key: ObjectKey): Promise<ObjectHead | null> {
    const found = this.objects.get(key);
    return found ? { size: found.body.length, contentType: found.contentType } : null;
  }

  async delete(key: ObjectKey): Promise<void> {
    this.objects.delete(key);
  }

  async list(prefix: string, options: { cursor?: string; limit?: number } = {}): Promise<ListPage> {
    const limit = options.limit ?? 1000;
    const all = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const cursor = options.cursor;
    const start = cursor ? all.findIndex((k) => k > cursor) : 0;
    if (start < 0) return { keys: [] };
    const keys = all.slice(start, start + limit);
    const more = start + limit < all.length;
    return more ? { keys, nextCursor: keys[keys.length - 1] } : { keys };
  }

  async presignUpload(input: PresignUploadInput): Promise<PresignedRequest> {
    return {
      url: `memory://objects/${input.key}?op=put&expires=${input.expiresInSeconds}`,
      method: 'PUT',
      headers: { 'content-type': input.contentType, 'content-length': String(input.contentLength) },
      expiresAt: new Date(this.now().getTime() + input.expiresInSeconds * 1000),
    };
  }

  async presignDownload(input: PresignDownloadInput): Promise<PresignedRequest> {
    return {
      url: `memory://objects/${input.key}?op=get&expires=${input.expiresInSeconds}`,
      method: 'GET',
      headers: {},
      expiresAt: new Date(this.now().getTime() + input.expiresInSeconds * 1000),
    };
  }
}

/** File metadata held in memory. Records are copied on the way in and out. */
export class InMemoryFileRepository implements FileRepository {
  private readonly records = new Map<string, FileRecord>();

  private static id(tenantId: string, id: string): string {
    return `${tenantId}\u0000${id}`;
  }

  async insert(record: FileRecord): Promise<void> {
    const id = InMemoryFileRepository.id(record.tenantId, record.id);
    if (this.records.has(id)) throw new Error('File record already exists');
    this.records.set(id, { ...record });
  }

  async get(tenantId: string, id: string): Promise<FileRecord | null> {
    const found = this.records.get(InMemoryFileRepository.id(tenantId, id));
    return found ? { ...found } : null;
  }

  async update(tenantId: string, id: string, patch: FilePatch): Promise<FileRecord> {
    const keyed = InMemoryFileRepository.id(tenantId, id);
    const found = this.records.get(keyed);
    if (!found) throw new Error('File record not found');
    const next = { ...found, ...patch };
    this.records.set(keyed, next);
    return { ...next };
  }

  async list(tenantId: string, options: { status?: FileStatus; limit?: number } = {}): Promise<FileRecord[]> {
    return [...this.records.values()]
      .filter((r) => r.tenantId === tenantId && (!options.status || r.status === options.status))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, options.limit ?? 1000)
      .map((r) => ({ ...r }));
  }
}
