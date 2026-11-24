import type { ObjectKey } from './keys';

export interface PutOptions {
  contentType: string;
  metadata?: Record<string, string>;
}

export interface ObjectHead {
  size: number;
  contentType: string;
  etag?: string;
}

export interface StoredObject extends ObjectHead {
  body: Uint8Array;
}

export interface ListPage {
  keys: string[];
  /** Pass back as `cursor` to read the next page; absent on the last page. */
  nextCursor?: string;
}

/** Storage port. Every method takes a branded key, so the tenant prefix is already checked. */
export interface ObjectStorage {
  put(key: ObjectKey, body: Uint8Array, options: PutOptions): Promise<void>;
  get(key: ObjectKey): Promise<StoredObject | null>;
  head(key: ObjectKey): Promise<ObjectHead | null>;
  delete(key: ObjectKey): Promise<void>;
  /** Lists keys under a prefix made by `buildPrefix`. */
  list(prefix: string, options?: { cursor?: string; limit?: number }): Promise<ListPage>;
}

export interface PresignUploadInput {
  key: ObjectKey;
  contentType: string;
  /** Exact size the client will send. The URL is signed for this length. */
  contentLength: number;
  expiresInSeconds: number;
  /**
   * Who the upload is for. Cloud adapters ignore it. The local adapter binds its token to it,
   * because the bytes come back through this API rather than straight to storage.
   */
  upload?: { id: string; tenantId: string; userId: string };
}

export interface PresignDownloadInput {
  key: ObjectKey;
  expiresInSeconds: number;
  /** Suggested download name, sent as Content-Disposition. */
  downloadName?: string;
}

export interface PresignedRequest {
  url: string;
  method: 'PUT' | 'GET';
  /** Headers the client must send unchanged for the signature to match. */
  headers: Record<string, string>;
  expiresAt: Date;
}

/**
 * Issues short-lived URLs for upload and download. The cloud adapters point at the storage
 * service itself; the local adapter points at a path of this API (technical plan D20, ADR-0021).
 */
export interface ObjectPresigner {
  presignUpload(input: PresignUploadInput): Promise<PresignedRequest>;
  presignDownload(input: PresignDownloadInput): Promise<PresignedRequest>;
}

export type FileStatus = 'pending' | 'available' | 'rejected';

export interface FileRecord {
  id: string;
  tenantId: string;
  key: string;
  fileName: string;
  contentType: string;
  /** Size declared when the upload was requested. */
  declaredSize: number;
  status: FileStatus;
  /** Why a file was rejected, when it was. */
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type FilePatch = Partial<Pick<FileRecord, 'status' | 'rejectionReason' | 'updatedAt'>>;

/** File metadata port. Every read and write is scoped by tenant. */
export interface FileRepository {
  insert(record: FileRecord): Promise<void>;
  get(tenantId: string, id: string): Promise<FileRecord | null>;
  update(tenantId: string, id: string, patch: FilePatch): Promise<FileRecord>;
  list(tenantId: string, options?: { status?: FileStatus; limit?: number }): Promise<FileRecord[]>;
}

export type ScanVerdict =
  | { verdict: 'clean' }
  | { verdict: 'infected'; reason: string }
  | { verdict: 'error'; reason: string };

export interface ScanRequest {
  tenantId: string;
  fileId: string;
  key: ObjectKey;
  contentType: string;
  size: number;
  /** Reads the object, for scanners that need the bytes. */
  read(): Promise<Uint8Array>;
}

/** Hook a host implements to scan uploads, for example by calling an antivirus service. */
export interface ScanHook {
  scan(request: ScanRequest): Promise<ScanVerdict>;
}
