const INLINE_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg']);
const NAME_MAX_LENGTH = 150;
const FALLBACK_NAME = 'file';

/**
 * A photo opens in the page; any other file downloads. The plain `filename` keeps safe ASCII only,
 * so a stored name cannot break out of the header; `filename*` carries the real name, percent-encoded.
 */
export function photoDisposition(name: string, contentType: string): string {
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
