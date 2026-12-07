const INLINE_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg']);
const NAME_MAX_LENGTH = 150;
const FALLBACK_NAME = 'file';

export interface StoredFileToServe {
  name: string;
  contentType: string;
  sizeInBytes: number;
}

function contentDisposition(name: string, contentType: string): string {
  const cleaned = name
    .replace(/[^\x20-\x7e\u00a0-\uffff]/g, '')
    .trim()
    .slice(0, NAME_MAX_LENGTH);
  const plain = cleaned.replace(/[^A-Za-z0-9 ._()-]/g, '_') || FALLBACK_NAME;
  const encoded = encodeURIComponent(cleaned || FALLBACK_NAME).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const kind = INLINE_TYPES.has(contentType) ? 'inline' : 'attachment';
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

/**
 * The response headers for sending the bytes of an upload, which is never trusted: the stored type
 * and length, `nosniff`, a sandboxing policy and no caching. Only a PNG or JPEG opens in the page;
 * any other type, an SVG included, downloads. The plain `filename` keeps safe ASCII only, so a
 * stored name cannot break out of the header; `filename*` carries the real name, percent-encoded.
 */
export function storedFileHeaders(file: StoredFileToServe): Record<string, string> {
  return {
    'cache-control': 'private, no-store',
    'content-type': file.contentType,
    'content-length': String(file.sizeInBytes),
    'content-disposition': contentDisposition(file.name, file.contentType),
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  };
}
