/** The address without its query string, which can hold search text, a code or a token. */
export function withoutQuery(url: string): string {
  return url.split('?')[0] ?? '';
}
