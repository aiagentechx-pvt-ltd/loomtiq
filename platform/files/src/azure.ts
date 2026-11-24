import {
  BlobSASPermissions,
  BlobServiceClient,
  generateBlobSASQueryParameters,
  SASProtocol,
  StorageSharedKeyCredential,
  type ContainerClient,
} from '@azure/storage-blob';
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

export interface AzureStorageConfig {
  account: string;
  container: string;
  /** The storage account key. SAS tokens are signed with it. */
  accountKey: string;
  /** Set for a sovereign cloud or an emulator. Default `https://<account>.blob.core.windows.net`. */
  endpoint?: string;
}

function isNotFound(error: unknown): boolean {
  const e = error as { statusCode?: number; code?: string };
  return e?.statusCode === 404 || e?.code === 'BlobNotFound';
}

/** Azure Blob Storage. Objects are private; clients get short-lived SAS URLs. */
export class AzureObjectStorage implements ObjectStorage, ObjectPresigner {
  constructor(
    private readonly container: ContainerClient,
    private readonly credential: StorageSharedKeyCredential,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async put(key: ObjectKey, body: Uint8Array, options: PutOptions): Promise<void> {
    await this.container.getBlockBlobClient(key).uploadData(body, {
      blobHTTPHeaders: { blobContentType: options.contentType },
      metadata: options.metadata,
    });
  }

  async get(key: ObjectKey): Promise<StoredObject | null> {
    try {
      const blob = this.container.getBlockBlobClient(key);
      const [body, props] = await Promise.all([blob.downloadToBuffer(), blob.getProperties()]);
      return {
        body: new Uint8Array(body),
        size: body.length,
        contentType: props.contentType ?? 'application/octet-stream',
        etag: props.etag,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async head(key: ObjectKey): Promise<ObjectHead | null> {
    try {
      const props = await this.container.getBlockBlobClient(key).getProperties();
      return {
        size: props.contentLength ?? 0,
        contentType: props.contentType ?? 'application/octet-stream',
        etag: props.etag,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: ObjectKey): Promise<void> {
    await this.container.getBlockBlobClient(key).deleteIfExists();
  }

  async list(prefix: string, options: { cursor?: string; limit?: number } = {}): Promise<ListPage> {
    const pages = this.container
      .listBlobsFlat({ prefix })
      .byPage({ continuationToken: options.cursor, maxPageSize: options.limit });
    const page = (await pages.next()).value;
    if (!page) return { keys: [] };
    const keys = page.segment.blobItems.map((item: { name: string }) => item.name);
    return page.continuationToken ? { keys, nextCursor: page.continuationToken } : { keys };
  }

  /**
   * A SAS with create and write permission on this one blob. A SAS cannot pin the content type
   * or length, so `completeUpload` is what checks them against what was declared. The
   * `x-ms-blob-type` header is required by Put Blob.
   */
  async presignUpload(input: PresignUploadInput): Promise<PresignedRequest> {
    const expiresAt = new Date(this.now().getTime() + input.expiresInSeconds * 1000);
    return {
      url: this.sasUrl(input.key, 'cw', expiresAt),
      method: 'PUT',
      headers: { 'x-ms-blob-type': 'BlockBlob', 'content-type': input.contentType },
      expiresAt,
    };
  }

  async presignDownload(input: PresignDownloadInput): Promise<PresignedRequest> {
    const expiresAt = new Date(this.now().getTime() + input.expiresInSeconds * 1000);
    const disposition = input.downloadName
      ? `attachment; filename="${input.downloadName.replace(/[^A-Za-z0-9._-]/g, '_')}"`
      : undefined;
    return {
      url: this.sasUrl(input.key, 'r', expiresAt, disposition),
      method: 'GET',
      headers: {},
      expiresAt,
    };
  }

  private sasUrl(
    key: string,
    permissions: string,
    expiresOn: Date,
    contentDisposition?: string,
  ): string {
    const blob = this.container.getBlockBlobClient(key);
    const sas = generateBlobSASQueryParameters(
      {
        containerName: this.container.containerName,
        blobName: key,
        permissions: BlobSASPermissions.parse(permissions),
        // A little earlier than now, so a slightly slow clock on the storage side does not refuse it.
        startsOn: new Date(this.now().getTime() - 60_000),
        expiresOn,
        protocol: blob.url.startsWith('https:') ? SASProtocol.Https : SASProtocol.HttpsAndHttp,
        ...(contentDisposition ? { contentDisposition } : {}),
      },
      this.credential,
    ).toString();
    return `${blob.url}?${sas}`;
  }
}

/** Builds an `AzureObjectStorage` from plain configuration. Creates no container: it must exist. */
export function createAzureStorage(config: AzureStorageConfig): AzureObjectStorage {
  const credential = new StorageSharedKeyCredential(config.account, config.accountKey);
  const endpoint = config.endpoint ?? `https://${config.account}.blob.core.windows.net`;
  const service = new BlobServiceClient(endpoint, credential);
  return new AzureObjectStorage(service.getContainerClient(config.container), credential);
}
