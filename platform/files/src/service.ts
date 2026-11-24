import { randomUUID } from 'node:crypto';
import { buildObjectKey, parseObjectKey } from './keys';
import {
  assertUploadAllowed,
  normalizeContentType,
  resolveExpiry,
  type UploadPolicy,
} from './policy';
import type {
  FileRecord,
  FileRepository,
  ObjectPresigner,
  ObjectStorage,
  PresignedRequest,
  ScanHook,
} from './ports';

export class FileNotFoundError extends Error {
  constructor() {
    super('File not found');
    this.name = 'FileNotFoundError';
  }
}

export class FileNotAvailableError extends Error {
  constructor(readonly status: FileRecord['status']) {
    super(`File is ${status} and cannot be downloaded`);
    this.name = 'FileNotAvailableError';
  }
}

export interface FileServiceDeps {
  storage: ObjectStorage;
  presigner: ObjectPresigner;
  files: FileRepository;
  /** Required. A file stays `pending` until this hook returns `clean`. */
  scanHook: ScanHook;
  policy: UploadPolicy;
  now?: () => Date;
  newId?: () => string;
}

export interface RequestUploadInput {
  fileName: string;
  contentType: string;
  size: number;
  folders?: readonly string[];
}

export interface UploadBytesInput extends RequestUploadInput {
  body: Uint8Array;
}

/** Hook for development only: marks every file clean without looking at it. */
export const passThroughScanHook: ScanHook = { scan: async () => ({ verdict: 'clean' }) };

/**
 * Tenant-scoped file workflow: request an upload, let the client send bytes to
 * storage, confirm the upload, scan it, and only then allow downloads.
 */
export class FileService {
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(private readonly deps: FileServiceDeps) {
    this.now = deps.now ?? (() => new Date());
    this.newId = deps.newId ?? randomUUID;
  }

  /** Validates the declared type and size, records a pending file and returns a short-lived upload URL. */
  async requestUpload(tenantId: string, input: RequestUploadInput): Promise<{ file: FileRecord; upload: PresignedRequest }> {
    const record = await this.createRecord(tenantId, input);
    const upload = await this.deps.presigner.presignUpload({
      key: parseObjectKey(record.key, tenantId),
      contentType: record.contentType,
      contentLength: record.declaredSize,
      expiresInSeconds: resolveExpiry(this.deps.policy),
    });
    return { file: record, upload };
  }

  /** Server-side upload, for files the host generates itself. Goes through the same checks and scan. */
  async uploadBytes(tenantId: string, input: UploadBytesInput): Promise<FileRecord> {
    const record = await this.createRecord(tenantId, { ...input, size: input.body.length });
    await this.deps.storage.put(parseObjectKey(record.key, tenantId), input.body, { contentType: record.contentType });
    return this.completeUpload(tenantId, record.id);
  }

  /**
   * Call after the client reports that its upload finished. Checks the stored object
   * against what was declared, runs the scan hook and updates the status. When the
   * scanner reports an error the file stays `pending`, so the call can be repeated.
   */
  async completeUpload(tenantId: string, fileId: string): Promise<FileRecord> {
    const record = await this.require(tenantId, fileId);
    if (record.status !== 'pending') return record;
    const key = parseObjectKey(record.key, tenantId);

    const head = await this.deps.storage.head(key);
    if (!head) return record;

    if (head.size !== record.declaredSize || normalizeContentType(head.contentType) !== record.contentType) {
      return this.reject(record, 'stored object does not match the declared size or content type');
    }

    const verdict = await this.deps.scanHook.scan({
      tenantId,
      fileId,
      key,
      contentType: record.contentType,
      size: head.size,
      read: async () => (await this.deps.storage.get(key))?.body ?? new Uint8Array(),
    });

    if (verdict.verdict === 'clean') {
      return this.deps.files.update(tenantId, fileId, { status: 'available', updatedAt: this.now() });
    }
    if (verdict.verdict === 'infected') return this.reject(record, verdict.reason);
    return record;
  }

  /** Returns a short-lived download URL. Only files that passed the scan are available. */
  async getDownload(tenantId: string, fileId: string): Promise<PresignedRequest> {
    const record = await this.require(tenantId, fileId);
    if (record.status !== 'available') throw new FileNotAvailableError(record.status);
    return this.deps.presigner.presignDownload({
      key: parseObjectKey(record.key, tenantId),
      expiresInSeconds: resolveExpiry(this.deps.policy),
      downloadName: record.fileName,
    });
  }

  async get(tenantId: string, fileId: string): Promise<FileRecord> {
    return this.require(tenantId, fileId);
  }

  /** Removes the object and marks the record rejected so it can no longer be downloaded. */
  async remove(tenantId: string, fileId: string): Promise<void> {
    const record = await this.require(tenantId, fileId);
    await this.deps.storage.delete(parseObjectKey(record.key, tenantId));
    await this.deps.files.update(tenantId, fileId, { status: 'rejected', rejectionReason: 'removed', updatedAt: this.now() });
  }

  private async createRecord(tenantId: string, input: RequestUploadInput): Promise<FileRecord> {
    const contentType = normalizeContentType(input.contentType);
    assertUploadAllowed(this.deps.policy, contentType, input.size);
    const id = this.newId();
    const key = buildObjectKey({ tenantId, folders: input.folders, fileId: id, fileName: input.fileName });
    const now = this.now();
    const record: FileRecord = {
      id,
      tenantId,
      key,
      fileName: input.fileName,
      contentType,
      declaredSize: input.size,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    await this.deps.files.insert(record);
    return record;
  }

  private async reject(record: FileRecord, reason: string): Promise<FileRecord> {
    await this.deps.storage.delete(parseObjectKey(record.key, record.tenantId));
    return this.deps.files.update(record.tenantId, record.id, {
      status: 'rejected',
      rejectionReason: reason,
      updatedAt: this.now(),
    });
  }

  private async require(tenantId: string, fileId: string): Promise<FileRecord> {
    const record = await this.deps.files.get(tenantId, fileId);
    if (!record) throw new FileNotFoundError();
    return record;
  }
}
