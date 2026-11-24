/** Admin URL for the OIDC integration test, or null when Testcontainers should start Postgres. */
export function externalAdminUrl(env: NodeJS.ProcessEnv): string | null {
  const explicit = env.IAM_TEST_DATABASE_URL?.trim();
  if (explicit) {
    return explicit;
  }
  // CI already sets this on the integration-test step. Same server, separate database.
  const migration = env.MIGRATION_DATABASE_URL?.trim();
  if (migration) {
    return migration;
  }
  return null;
}

/**
 * Name of the database the integration test creates. CI leaves it as `iam`. Parallel
 * worktrees on one Postgres server set IAM_TEST_DATABASE_NAME so they do not share it.
 */
export function testDatabaseName(env: NodeJS.ProcessEnv): string {
  return env.IAM_TEST_DATABASE_NAME?.trim() || 'iam';
}
