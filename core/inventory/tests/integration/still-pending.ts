/** True when the attempt has neither finished nor failed after `waitMs`. */
export async function stillPending(attempt: Promise<unknown>, waitMs: number): Promise<boolean> {
  const pending = Symbol('pending');
  const outcome = await Promise.race([
    attempt.then(
      () => 'done',
      () => 'done',
    ),
    new Promise<typeof pending>((resolve) => {
      setTimeout(() => resolve(pending), waitMs);
    }),
  ]);
  return outcome === pending;
}
