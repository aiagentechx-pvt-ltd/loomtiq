/**
 * Object keys are always `<tenantId>/<folder>/.../<fileId>.<ext>`. This module is the
 * only place that creates the branded `ObjectKey` type, so a storage call can never
 * receive a key that was assembled by hand or that points into another tenant.
 */

declare const objectKeyBrand: unique symbol;

/** A validated, tenant-prefixed object key. Create one with `buildObjectKey` or `parseObjectKey`. */
export type ObjectKey = string & { readonly [objectKeyBrand]: true };

export class InvalidObjectKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidObjectKeyError';
  }
}

const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const MAX_KEY_LENGTH = 512;

export interface BuildKeyInput {
  tenantId: string;
  /** Optional folders below the tenant, for example `['contracts', '2026']`. */
  folders?: readonly string[];
  /** Unique id of the stored file. Keeps two uploads of the same name apart. */
  fileId: string;
  /** Original name, kept only for its extension; the rest is replaced by the id. */
  fileName?: string;
}

function assertTenantId(tenantId: string): void {
  if (!TENANT_ID.test(tenantId)) {
    throw new InvalidObjectKeyError('Tenant id is not valid for use in an object key');
  }
}

function assertSegment(segment: string, what: string): void {
  if (!SEGMENT.test(segment) || segment.includes('..') || segment.endsWith('.')) {
    throw new InvalidObjectKeyError(`${what} contains characters that are not allowed in an object key`);
  }
}

function extensionOf(fileName: string | undefined): string {
  if (!fileName) return '';
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  const ext = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? `.${ext}` : '';
}

/** Builds the key for a new file. Throws `InvalidObjectKeyError` on any unsafe part. */
export function buildObjectKey(input: BuildKeyInput): ObjectKey {
  assertTenantId(input.tenantId);
  const folders = input.folders ?? [];
  folders.forEach((f) => assertSegment(f, 'Folder name'));
  assertSegment(input.fileId, 'File id');
  const key = [input.tenantId, ...folders, `${input.fileId}${extensionOf(input.fileName)}`].join('/');
  if (key.length > MAX_KEY_LENGTH) throw new InvalidObjectKeyError('Object key is too long');
  return key as ObjectKey;
}

/**
 * Re-validates a key read from storage or from a stored record and checks that it
 * belongs to `tenantId`. Rejects traversal (`..`, `.`), empty segments, backslashes,
 * percent-encoding and control characters.
 */
export function parseObjectKey(raw: string, tenantId: string): ObjectKey {
  assertTenantId(tenantId);
  if (raw.length === 0 || raw.length > MAX_KEY_LENGTH) throw new InvalidObjectKeyError('Object key has an invalid length');
  const segments = raw.split('/');
  if (segments[0] !== tenantId) throw new InvalidObjectKeyError('Object key does not belong to this tenant');
  if (segments.length < 2) throw new InvalidObjectKeyError('Object key has no file part');
  segments.slice(1).forEach((s) => assertSegment(s, 'Object key segment'));
  return raw as ObjectKey;
}

/** Builds a listing prefix inside a tenant, always ending in `/`. */
export function buildPrefix(tenantId: string, folders: readonly string[] = []): string {
  assertTenantId(tenantId);
  folders.forEach((f) => assertSegment(f, 'Folder name'));
  return [tenantId, ...folders].join('/') + '/';
}
