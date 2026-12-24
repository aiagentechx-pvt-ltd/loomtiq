/** A code of the database or the network, such as `23505` or `ECONNREFUSED`. */
const ERROR_CODE = /^[A-Z0-9_]+$/;

/**
 * What a log may say about an error: its class and its code, also from its cause. Never its
 * message: that of a database error holds the values of the query.
 */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) {
    return typeof error;
  }
  const code = codeOf(error) ?? codeOf(error.cause);
  return code === undefined ? error.constructor.name : `${error.constructor.name} ${code}`;
}

function codeOf(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'string') {
    return undefined;
  }
  return ERROR_CODE.test(error.code) ? error.code : undefined;
}
