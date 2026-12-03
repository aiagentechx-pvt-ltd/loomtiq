/** Five characters: digit or capital letter (SQLSTATE; also matches some Node codes). */
const SQLSTATE = /^[0-9A-Z]{5}$/;

/** SQLSTATE from a pg error, including when a wrapper stores it on `cause`. */
export function postgresCode(error: unknown): string | null {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if ('code' in current && typeof current.code === 'string' && SQLSTATE.test(current.code)) {
      return current.code;
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return null;
}

/** Pass when `run` fails with this SQLSTATE on the error or its `cause` chain. */
export async function expectPostgres(code: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const seen = postgresCode(error);
    if (seen === code) {
      return;
    }
    throw new Error(`expected SQLSTATE ${code}, saw ${seen ?? 'none'}`, { cause: error });
  }
  throw new Error(`expected SQLSTATE ${code}`);
}
