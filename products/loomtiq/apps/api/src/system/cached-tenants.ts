/** How long the workers keep a tenant list before they read it again. */
export const TENANT_LIST_REFRESH_MS = 300_000;

/**
 * Keeps the last tenant list for `refreshMs`, so a worker that runs every few seconds does not
 * list IAM's organisations, and count each one's users, on every pass. A read that fails is not
 * kept: that pass fails as before and the next one reads again.
 */
export function cachedTenantList<Tenants extends readonly string[]>(
  read: () => Promise<Tenants>,
  refreshMs: number,
  clock: () => number,
): () => Promise<Tenants> {
  let kept: { tenants: Tenants; readAt: number } | undefined;
  return async () => {
    const age = kept ? clock() - kept.readAt : undefined;
    // An age below zero means the clock was stepped back: read again.
    if (kept && age !== undefined && age >= 0 && age < refreshMs) {
      return kept.tenants;
    }
    const readAt = clock();
    kept = { tenants: await read(), readAt };
    return kept.tenants;
  };
}
