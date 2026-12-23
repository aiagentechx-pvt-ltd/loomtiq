/** How long a sign-in, a sign-out or an expiry waits for one IAM call that only cleans up after it. */
export const IAM_CLEANUP_LIMIT_MS = 3_000;

/**
 * How long a refresh waits for IAM's tokens, and again for the check of the new one. The session row is
 * locked meanwhile, and the database closes a transaction that is idle for 30 seconds
 * (`platform/db`), so twice this stays below that.
 */
export const IAM_REFRESH_LIMIT_MS = 10_000;

/**
 * The answer of an IAM call, or an error after `ms`. The call itself is not stopped and may still
 * succeed later; a late failure is dropped, so it is never an unhandled rejection.
 */
export function iamAnswerWithin<T>(call: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`IAM did not answer within ${ms} ms.`));
    }, ms);
    call.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
