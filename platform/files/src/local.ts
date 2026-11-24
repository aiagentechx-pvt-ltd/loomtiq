import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { ObjectKey } from './keys';
import { normalizeContentType } from './policy';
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

export type LocalUploadFailure =
  | 'token_invalid'
  | 'token_expired'
  | 'token_used'
  | 'token_mismatch'
  | 'content_length'
  | 'content_type'
  | 'too_large'
  | 'incomplete';

/** The upload route turns this into a `WRITE-001` naming `field`. */
export class LocalUploadError extends Error {
  constructor(
    readonly reason: LocalUploadFailure,
    readonly field: 'token' | 'size' | 'contentType',
    message: string,
  ) {
    super(message);
    this.name = 'LocalUploadError';
  }
}

export class LocalPathError extends Error {
  constructor() {
    super('The object key resolves outside the storage root');
    this.name = 'LocalPathError';
  }
}

/** What a valid upload token authorises. Every field is signed. */
export interface UploadGrant {
  id: string;
  tenantId: string;
  userId: string;
  key: string;
  size: number;
  contentType: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

interface TokenPayload extends UploadGrant {
  op: 'put' | 'get';
}

export interface LocalStorageConfig {
  /** Directory that holds every tenant's files. A shared volume or NFS mount when there are several API instances. */
  root: string;
  /** Secret that signs upload and download tokens. At least 32 bytes. */
  signingKey: Uint8Array;
  now?: () => Date;
  /** Largest upload the receive route accepts, whatever the token says. */
  maxUploadBytes?: number;
}

export interface UploadBody {
  /** Raw `Content-Length` header, if the client sent one. */
  contentLength: string | undefined;
  /** Raw `Content-Type` header. */
  contentType: string | undefined;
  stream: AsyncIterable<Uint8Array>;
}

const META_DIR = '.meta';
const TMP_DIR = '.tmp';
const USED_DIR = '.used';

/**
 * Files on a local or shared disk. Beside the data it keeps the content type (`.meta`) so `head`
 * answers like S3 does, temporary files (`.tmp`) and one marker per spent upload token (`.used`).
 * Tenant ids start with a letter or digit, so none of these directory names can be a tenant.
 *
 * With several API instances the root must be a volume they all share. Browser uploads come
 * back through `receiveUpload`, so the bytes pass through the API.
 */
export class LocalObjectStorage implements ObjectStorage, ObjectPresigner {
  private readonly root: string;
  private readonly now: () => Date;
  private readonly maxUploadBytes: number;

  constructor(private readonly config: LocalStorageConfig) {
    if (config.signingKey.length < 32)
      throw new Error('The upload signing key must be at least 32 bytes');
    this.root = resolve(config.root);
    this.now = config.now ?? (() => new Date());
    this.maxUploadBytes = config.maxUploadBytes ?? 10 * 1024 * 1024;
  }

  /** Resolves a key under the root. Refuses `..`, absolute paths and anything else that lands outside. */
  resolvePath(key: string, area?: string): string {
    // Keys are `tenant/folders/file`: never absolute and never a drive (`C:`), on any OS.
    if (
      key.length === 0 ||
      key.includes('\0') ||
      key.includes('\\') ||
      key.includes(':') ||
      key.startsWith('/')
    ) {
      throw new LocalPathError();
    }
    const base = area ? resolve(this.root, area) : this.root;
    const target = resolve(base, key);
    if (!target.startsWith(base + sep)) throw new LocalPathError();
    if (target.startsWith(resolve(this.root, META_DIR) + sep) && !area) throw new LocalPathError();
    if ([TMP_DIR, USED_DIR].some((d) => target.startsWith(resolve(this.root, d) + sep)) && !area) {
      throw new LocalPathError();
    }
    return target;
  }

  async put(key: ObjectKey, body: Uint8Array, options: PutOptions): Promise<void> {
    await this.writeObject(key, [body], options.contentType, body.length);
  }

  async get(key: ObjectKey): Promise<StoredObject | null> {
    const head = await this.head(key);
    if (!head) return null;
    try {
      const body = await readFile(this.resolvePath(key));
      return { ...head, body: new Uint8Array(body) };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async head(key: ObjectKey): Promise<ObjectHead | null> {
    try {
      const info = await stat(this.resolvePath(key));
      if (!info.isFile()) return null;
      const meta = JSON.parse(
        await readFile(this.resolvePath(`${key}.json`, META_DIR), 'utf8'),
      ) as {
        contentType?: string;
      };
      return { size: info.size, contentType: meta.contentType ?? 'application/octet-stream' };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async delete(key: ObjectKey): Promise<void> {
    for (const path of [this.resolvePath(key), this.resolvePath(`${key}.json`, META_DIR)]) {
      try {
        await unlink(path);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
  }

  async list(prefix: string, options: { cursor?: string; limit?: number } = {}): Promise<ListPage> {
    const dir = this.resolvePath(prefix.replace(/\/+$/, '') || '.');
    const found: string[] = [];
    const walk = async (current: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch (error) {
        if (isMissing(error)) return;
        throw error;
      }
      for (const entry of entries) {
        const full = resolve(current, entry.name);
        if (entry.isDirectory()) await walk(full);
        else
          found.push(
            full
              .slice(this.root.length + 1)
              .split(sep)
              .join('/'),
          );
      }
    };
    await walk(dir);
    const all = found.filter((k) => k.startsWith(prefix)).sort();
    const limit = options.limit ?? 1000;
    const start = options.cursor ? all.findIndex((k) => k > (options.cursor as string)) : 0;
    if (start < 0) return { keys: [] };
    const keys = all.slice(start, start + limit);
    return start + limit < all.length ? { keys, nextCursor: keys[keys.length - 1] } : { keys };
  }

  async presignUpload(input: PresignUploadInput): Promise<PresignedRequest> {
    if (!input.upload) throw new Error('The local adapter needs the upload id, tenant and user');
    const expiresAt = this.now().getTime() + input.expiresInSeconds * 1000;
    const token = this.sign({
      op: 'put',
      id: input.upload.id,
      tenantId: input.upload.tenantId,
      userId: input.upload.userId,
      key: input.key,
      size: input.contentLength,
      contentType: normalizeContentType(input.contentType),
      expiresAt,
    });
    return {
      // Relative, so it works behind a proxy and on localhost with no base URL.
      url: `/files/uploads/${input.upload.id}/content?token=${token}`,
      method: 'PUT',
      headers: { 'content-type': input.contentType, 'content-length': String(input.contentLength) },
      expiresAt: new Date(expiresAt),
    };
  }

  /**
   * A signed, short-lived path for reading an object back through the API. The streaming route
   * that serves it is a later task (tickets need downloads); the token is verified by `verifyDownload`.
   */
  async presignDownload(input: PresignDownloadInput): Promise<PresignedRequest> {
    const expiresAt = this.now().getTime() + input.expiresInSeconds * 1000;
    const token = this.sign({
      op: 'get',
      id: '',
      tenantId: String(input.key).split('/')[0] ?? '',
      userId: '',
      key: input.key,
      size: 0,
      contentType: '',
      expiresAt,
    });
    return {
      url: `/files/content?token=${token}`,
      method: 'GET',
      headers: {},
      expiresAt: new Date(expiresAt),
    };
  }

  /** Checks a download token and returns the key it names. */
  verifyDownload(token: string): { key: string; tenantId: string } {
    const payload = this.verify(token, 'get');
    return { key: payload.key, tenantId: payload.tenantId };
  }

  /** Checks the signature, the operation and the expiry of an upload token. Does not spend it. */
  verifyUpload(token: string): UploadGrant {
    const payload = this.verify(token, 'put');
    return {
      id: payload.id,
      tenantId: payload.tenantId,
      userId: payload.userId,
      key: payload.key,
      size: payload.size,
      contentType: payload.contentType,
      expiresAt: payload.expiresAt,
    };
  }

  /**
   * Takes the bytes of a browser upload. Order matters: the token must be genuine, unexpired and
   * issued for this upload, the headers must match what was declared, and only then is the token
   * spent and the body read. The file appears only after it is complete and its size is right.
   */
  async receiveUpload(
    token: string,
    uploadId: string,
    body: UploadBody,
    caller: { tenantId: string; userId: string },
  ): Promise<void> {
    const grant = this.verifyUpload(token);
    if (
      grant.id !== uploadId ||
      grant.tenantId !== caller.tenantId ||
      grant.userId !== caller.userId
    ) {
      throw new LocalUploadError(
        'token_mismatch',
        'token',
        'This upload link was not issued to you for this upload.',
      );
    }
    if (
      body.contentLength === undefined ||
      !/^\d+$/.test(body.contentLength) ||
      Number(body.contentLength) !== grant.size
    ) {
      throw new LocalUploadError(
        'content_length',
        'size',
        'The Content-Length does not match the declared size.',
      );
    }
    if (normalizeContentType(body.contentType ?? '') !== grant.contentType) {
      throw new LocalUploadError(
        'content_type',
        'contentType',
        'The Content-Type does not match the declared type.',
      );
    }
    if (grant.size > this.maxUploadBytes) {
      throw new LocalUploadError('too_large', 'size', 'The file is larger than the limit.');
    }
    await this.spend(token);
    await this.writeObject(grant.key, body.stream, grant.contentType, grant.size);
  }

  private async writeObject(
    key: string,
    source: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
    contentType: string,
    expectedSize: number,
  ): Promise<void> {
    const target = this.resolvePath(key);
    const metaTarget = this.resolvePath(`${key}.json`, META_DIR);
    const tmpDir = resolve(this.root, TMP_DIR);
    await mkdir(tmpDir, { recursive: true });
    await mkdir(dirname(target), { recursive: true });
    await mkdir(dirname(metaTarget), { recursive: true });
    const tmp = resolve(tmpDir, randomUUID());
    const metaTmp = resolve(tmpDir, randomUUID());
    const handle = await open(tmp, 'wx');
    let written = 0;
    try {
      try {
        for await (const chunk of source) {
          written += chunk.length;
          if (written > expectedSize || written > this.maxUploadBytes) {
            throw new LocalUploadError(
              'too_large',
              'size',
              'The body is larger than the declared size.',
            );
          }
          await handle.write(chunk);
        }
      } finally {
        await handle.close();
      }
      if (written !== expectedSize) {
        throw new LocalUploadError(
          'incomplete',
          'size',
          'The body is shorter than the declared size.',
        );
      }
      await writeFile(metaTmp, JSON.stringify({ contentType: normalizeContentType(contentType) }));
      // The data file is renamed last: `head` sees it only when its content type is already there.
      await rename(metaTmp, metaTarget);
      await rename(tmp, target);
    } finally {
      for (const leftover of [tmp, metaTmp]) {
        try {
          await unlink(leftover);
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
    }
  }

  /** One marker per spent token, created exclusively, so two instances sharing the volume cannot both use it. */
  private async spend(token: string): Promise<void> {
    const dir = resolve(this.root, USED_DIR);
    await mkdir(dir, { recursive: true });
    const marker = resolve(dir, createHash('sha256').update(token).digest('hex'));
    try {
      await (await open(marker, 'wx')).close();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new LocalUploadError(
          'token_used',
          'token',
          'This upload link has already been used.',
        );
      }
      throw error;
    }
  }

  private sign(payload: TokenPayload): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${this.mac(body)}`;
  }

  private mac(body: string): string {
    return createHmac('sha256', this.config.signingKey).update(body).digest('base64url');
  }

  private verify(token: string, op: TokenPayload['op']): TokenPayload {
    const [body, mac, extra] = token.split('.');
    if (!body || !mac || extra !== undefined) throw invalidToken();
    const expected = Buffer.from(this.mac(body));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw invalidToken();
    let payload: TokenPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    } catch {
      throw invalidToken();
    }
    if (payload.op !== op) throw invalidToken();
    if (!Number.isFinite(payload.expiresAt) || payload.expiresAt <= this.now().getTime()) {
      throw new LocalUploadError('token_expired', 'token', 'This upload link has expired.');
    }
    return payload;
  }
}

function invalidToken(): LocalUploadError {
  return new LocalUploadError('token_invalid', 'token', 'This upload link is not valid.');
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
