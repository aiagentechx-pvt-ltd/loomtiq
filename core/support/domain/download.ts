const UNSAFE_IN_QUOTES = new Set(['"', '\\', '/', ';']);

function isPrintable(char: string): boolean {
  const code = char.charCodeAt(0);
  return code >= 0x20 && code !== 0x7f;
}

function isPlain(char: string): boolean {
  const code = char.charCodeAt(0);
  return code >= 0x20 && code <= 0x7e && !UNSAFE_IN_QUOTES.has(char);
}

/**
 * A `Content-Disposition` that always downloads and never shows the file in the page. The plain
 * `filename` keeps printable ASCII only, with no quote, backslash, slash or semicolon, so a stored
 * name cannot break out of the header; `filename*` carries the real name, percent-encoded.
 */
export function attachmentDisposition(name: string): string {
  const cleaned = [...name].filter(isPrintable).join('').trim().slice(0, 150);
  const plain = [...cleaned].map((char) => (isPlain(char) ? char : '_')).join('') || 'file';
  const encoded = encodeURIComponent(cleaned || 'file').replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
