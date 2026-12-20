export type Reachability = 'online' | 'offline';

/** How long `/health` may take before the device counts as offline. */
export const PROBE_TIMEOUT_MS = 5000;

/** Asks `GET {apiBaseUrl}/health`: only a 200 within the timeout is online. */
export async function probeApi(
  apiBaseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Reachability> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${apiBaseUrl}/health`, { signal: abort.signal });
    return response.ok ? 'online' : 'offline';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}
