export interface UploadPolicy {
  /** Exact types (`application/pdf`) or wildcards (`image/*`). Matched case-insensitively. */
  allowedContentTypes: readonly string[];
  maxSizeBytes: number;
  /** Lifetime of pre-signed URLs. Defaults to 300 seconds; never above 900. */
  urlExpirySeconds?: number;
}

export const DEFAULT_URL_EXPIRY_SECONDS = 300;
export const MAX_URL_EXPIRY_SECONDS = 900;

export type UploadRejection = 'content_type_not_allowed' | 'too_large' | 'empty' | 'invalid_size';

export class UploadRejectedError extends Error {
  constructor(
    readonly code: UploadRejection,
    message: string,
  ) {
    super(message);
    this.name = 'UploadRejectedError';
  }
}

export function resolveExpiry(policy: UploadPolicy): number {
  const requested = policy.urlExpirySeconds ?? DEFAULT_URL_EXPIRY_SECONDS;
  if (!Number.isInteger(requested) || requested < 1) throw new Error('urlExpirySeconds must be a positive integer');
  return Math.min(requested, MAX_URL_EXPIRY_SECONDS);
}

export function normalizeContentType(contentType: string): string {
  return (contentType.split(';')[0] ?? '').trim().toLowerCase();
}

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

export function isContentTypeAllowed(policy: UploadPolicy, contentType: string): boolean {
  const type = normalizeContentType(contentType);
  if (!MEDIA_TYPE.test(type)) return false;
  return policy.allowedContentTypes.some((allowed) => {
    const a = allowed.toLowerCase();
    return a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : a === type;
  });
}

/** Throws `UploadRejectedError` when the declared type or size breaks the policy. */
export function assertUploadAllowed(policy: UploadPolicy, contentType: string, size: number): void {
  if (!Number.isInteger(size) || size < 0) throw new UploadRejectedError('invalid_size', 'Size must be a whole number of bytes');
  if (size === 0) throw new UploadRejectedError('empty', 'Empty files are not accepted');
  if (size > policy.maxSizeBytes) {
    throw new UploadRejectedError('too_large', `File exceeds the limit of ${policy.maxSizeBytes} bytes`);
  }
  if (!isContentTypeAllowed(policy, contentType)) {
    throw new UploadRejectedError('content_type_not_allowed', `Content type ${normalizeContentType(contentType)} is not allowed`);
  }
}
