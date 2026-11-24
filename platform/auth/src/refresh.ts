/** Rotate the refresh token when the access token has this long left, or less. */
export const ACCESS_TOKEN_REFRESH_LEAD_MS = 120_000;

export function accessTokenNeedsRefresh(
  expiresAt: Date,
  now: Date,
  leadMs = ACCESS_TOKEN_REFRESH_LEAD_MS,
): boolean {
  return expiresAt.getTime() - now.getTime() <= leadMs;
}
