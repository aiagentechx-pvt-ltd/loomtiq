/** The address of one inspection request, where it is decided. */
export function requestPath(requestId: string): string {
  return `/quality/requests/${encodeURIComponent(requestId)}`;
}
