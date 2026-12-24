/** Throws what went wrong among calls that all had to end first: the one error, or all of them together. */
export function throwRejected(
  results: readonly PromiseSettledResult<unknown>[],
  message: string,
): void {
  const reasons = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (reasons.length === 1) {
    throw reasons[0];
  }
  if (reasons.length > 1) {
    throw new AggregateError(reasons, message);
  }
}
