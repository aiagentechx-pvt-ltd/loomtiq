/**
 * Absolute http(s) URLs only (S-2). Parsed with the URL constructor.
 * The return value is the parser's href, never the original string.
 */
export function safeHttpUrl(value: string): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 32 || code === 127) return null
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username.length > 0 || url.password.length > 0) return null
  return url.href
}
