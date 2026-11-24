import { configuredAdminUrl } from './admin-url';

export interface TestServer {
  adminUrl: string;
  /** Stops a container this process started. A configured URL has nothing to stop. */
  stop: () => Promise<void>;
  owned: boolean;
}

/** Use the CI or compose server when a URL is set. Otherwise start PostgreSQL 16. */
export async function startServer(): Promise<TestServer> {
  const configured = configuredAdminUrl(process.env);
  if (configured) {
    const via = process.env.TEST_DATABASE_URL?.trim()
      ? 'TEST_DATABASE_URL'
      : 'MIGRATION_DATABASE_URL';
    console.info(`platform-testing database: postgres service (${via})`);
    return { adminUrl: configured, stop: async () => undefined, owned: false };
  }
  console.info('platform-testing database: testcontainers postgres:18');
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase('loomtiq')
    .withUsername('loomtiq')
    .withPassword('loomtiq')
    .start();
  return {
    adminUrl: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
    owned: true,
  };
}
