/**
 * Admin URL for the harness. `TEST_DATABASE_URL` wins, then `MIGRATION_DATABASE_URL`
 * (the CI Postgres service). Null means the caller starts Testcontainers.
 */
export function configuredAdminUrl(env: NodeJS.ProcessEnv): string | null {
  const explicit = env.TEST_DATABASE_URL?.trim();
  if (explicit) {
    return explicit;
  }
  const migration = env.MIGRATION_DATABASE_URL?.trim();
  if (migration) {
    return migration;
  }
  return null;
}
