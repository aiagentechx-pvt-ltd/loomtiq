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

export function isUniqueViolation(error: unknown): boolean {
  return walkCauseChain(
    error,
    (current) =>
      'code' in current && (current as { code?: unknown }).code === '23505',
  );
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
