export const MS_PER_SECOND = 1_000;

/** An adapter did not answer in time, so nobody knows what it did. */
class TimeLimitError extends Error {
  constructor(limitMs: number) {
    super(`No answer within ${limitMs / MS_PER_SECOND} seconds.`);
    this.name = 'TimeLimitError';
  }
}

/** Stops waiting at the limit, also when the call ignores its signal. A late answer is dropped. */
export async function withinTimeLimit<T>(
  limitMs: number,
  call: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = AbortSignal.timeout(limitMs);
  const answer = call(signal);
  const limit = new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new TimeLimitError(limitMs));
    });
  });
  try {
    return await Promise.race([answer, limit]);
  } catch (error) {
    // A call that heeds its signal fails first, with a text of its own for the same cause.
    throw signal.aborted ? new TimeLimitError(limitMs) : error;
  }
}
