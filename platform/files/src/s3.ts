import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ObjectKey } from './keys';
import type {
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

export interface S3StorageConfig {
  bucket: string;
  region: string;
  credentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
  /** Set for self-hosted or third-party S3-compatible servers. Leave unset for AWS. */
  endpoint?: string;
  /** Most self-hosted servers need path-style addressing (`https://host/bucket/key`). */
  forcePathStyle?: boolean;
}

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

/** Storage and pre-signing against any S3-compatible service. Objects are always private. */
export class S3ObjectStorage implements ObjectStorage, ObjectPresigner {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async put(key: ObjectKey, body: Uint8Array, options: PutOptions): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: options.contentType, Metadata: options.metadata }),
    );
  }

  async get(key: ObjectKey): Promise<StoredObject | null> {
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const body = out.Body ? await out.Body.transformToByteArray() : new Uint8Array();
      return { body, size: body.length, contentType: out.ContentType ?? 'application/octet-stream', etag: out.ETag };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async head(key: ObjectKey): Promise<ObjectHead | null> {
    try {
      const out = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: out.ContentLength ?? 0, contentType: out.ContentType ?? 'application/octet-stream', etag: out.ETag };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: ObjectKey): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async list(prefix: string, options: { cursor?: string; limit?: number } = {}): Promise<ListPage> {
    const out = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: prefix,
        ContinuationToken: options.cursor,
        MaxKeys: options.limit,
      }),
    );
    const keys = (out.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
    return out.NextContinuationToken ? { keys, nextCursor: out.NextContinuationToken } : { keys };
  }

  async presignUpload(input: PresignUploadInput): Promise<PresignedRequest> {
    // Signing the content type and length means the client cannot send a different type or size.
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
    });
    const url = await getSignedUrl(this.client, command, {
      expiresIn: input.expiresInSeconds,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
    return {
      url,
      method: 'PUT',
      headers: { 'content-type': input.contentType, 'content-length': String(input.contentLength) },
      expiresAt: new Date(this.now().getTime() + input.expiresInSeconds * 1000),
    };
  }

  async presignDownload(input: PresignDownloadInput): Promise<PresignedRequest> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: input.key,
      ResponseContentDisposition: input.downloadName
        ? `attachment; filename="${input.downloadName.replace(/[^A-Za-z0-9._-]/g, '_')}"`
        : undefined,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: input.expiresInSeconds });
    return { url, method: 'GET', headers: {}, expiresAt: new Date(this.now().getTime() + input.expiresInSeconds * 1000) };
  }
}

/** Builds an `S3ObjectStorage` from plain configuration. Pass `endpoint` for a self-hosted server. */
export function createS3Storage(config: S3StorageConfig, overrides: Partial<S3ClientConfig> = {}): S3ObjectStorage {
  const client = new S3Client({
    region: config.region,
    credentials: config.credentials,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle ?? config.endpoint !== undefined,
    ...overrides,
  });
  return new S3ObjectStorage(client, config.bucket);
}
