/**
 * The endpoints that end a session because someone asked for it, also when its time was already up.
 * Any other endpoint deletes an expired session only because it came across it.
 */
const END_PATHS: ReadonlySet<string> = new Set([
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/sign-out',
  '/revoke-session',
  '/revoke-sessions',
]);

export interface DeletedSession {
  expiresAt: Date;
  deviceId?: unknown;
}

/**
 * Whether the refresh tokens of a session go with it. Better Auth calls one hook both for a session
 * someone ended and for an expired one it clears away. An expired session keeps its tokens, which
 * have their own lifetime, except on a floor device.
 */
export function endsItsTokens(
  deleted: DeletedSession,
  path: string | undefined,
  now: Date,
): boolean {
  if (deleted.deviceId) {
    return true;
  }
  const isLive = deleted.expiresAt > now;
  return isLive || (path !== undefined && END_PATHS.has(path));
}
