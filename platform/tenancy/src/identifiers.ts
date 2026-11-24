const POSTGRES_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

export function assertPostgresIdentifier(value: string, label: string): void {
  if (!POSTGRES_IDENTIFIER.test(value) || value.length > 63) {
    throw new Error(
      `Invalid Postgres ${label} "${value}". Use a lowercase letter or underscore, then letters, digits, or underscores, at most 63 characters.`,
    );
  }
}
