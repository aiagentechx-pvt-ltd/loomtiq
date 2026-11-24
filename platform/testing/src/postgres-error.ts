/** SQLSTATE from a pg error, including when a wrapper stores it on `cause`. */
export function postgresCode(error: unknown): string | null {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
      return current.code;
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return null;
}
