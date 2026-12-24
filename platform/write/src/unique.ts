const CAUSE_WALK_DEPTH = 5;

function walkCauseChain(
  error: unknown,
  matches: (current: object) => boolean,
): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < CAUSE_WALK_DEPTH && current; depth += 1) {
    if (typeof current === 'object' && current !== null && matches(current)) {
      return true;
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

/** True when the error, or one of its causes, carries this PostgreSQL error code. */
export function hasSqlState(error: unknown, sqlState: string): boolean {
  return walkCauseChain(error, (current) => 'code' in current && current.code === sqlState);
}

export function isUniqueViolation(error: unknown): boolean {
  return hasSqlState(error, '23505');
}

/** True when a unique violation names this constraint (no message parsing). */
export function isUniqueViolationOn(
  error: unknown,
  constraint: string,
): boolean {
  return walkCauseChain(error, (current) => {
    if (!('code' in current) || (current as { code?: unknown }).code !== '23505') {
      return false;
    }
    return (
      'constraint' in current &&
      (current as { constraint?: unknown }).constraint === constraint
    );
  });
}

/** Runs a write. A violation of `constraint` calls `refuse`; any other error passes through. */
export async function refuseUniqueViolation<Result>(
  write: Promise<Result>,
  { constraint, refuse }: { readonly constraint: string; readonly refuse: () => never },
): Promise<Result> {
  try {
    return await write;
  } catch (error) {
    if (isUniqueViolationOn(error, constraint)) {
      refuse();
    }
    throw error;
  }
}
