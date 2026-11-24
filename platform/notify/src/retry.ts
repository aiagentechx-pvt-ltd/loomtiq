export interface RetryPolicy {
  /** Provider calls per channel (and per push token), including the first. Retries happen only when a `sleep` is supplied. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 30_000 };

/**
 * Exponential backoff with up to 25% jitter. `attempt` is the number of calls already
 * made. A delay requested by the provider wins when it is longer, up to the maximum.
 */
export function computeBackoff(
  attempt: number,
  policy: RetryPolicy,
  retryAfterMs: number | undefined,
  random: () => number = Math.random,
): number {
  const exp = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const jittered = exp + Math.floor(exp * 0.25 * random());
  return Math.min(policy.maxDelayMs, Math.max(jittered, retryAfterMs ?? 0));
}
