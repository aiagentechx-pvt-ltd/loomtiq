import type { IamDatabase } from './db.js';
import { createDatabase } from './db.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { migrateIam } from './migrate.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

export interface IntegrationDatabase {
  db: IamDatabase;
  /** Closes the connections and stops the container when one was started. */
  close: () => Promise<void>;
}

async function connect(
  url: string,
  stopContainer: () => Promise<void>,
): Promise<IntegrationDatabase> {
  const { db, pool } = createDatabase(url);
  await migrateIam(db);
  return {
    db,
    close: async () => {
      await pool.end();
      await stopContainer();
    },
  };
}

/** A migrated IAM database for an integration spec: the CI server when one is set, else a container. */
export async function openIntegrationDatabase(): Promise<IntegrationDatabase> {
  const adminUrl = externalAdminUrl(process.env);
  if (adminUrl) {
    return connect(
      await ensureDatabase(adminUrl, testDatabaseName(process.env)),
      async () => undefined,
    );
  }
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase(testDatabaseName(process.env))
    .withUsername('iam')
    .withPassword('iam')
    .start();
  return connect(container.getConnectionUri(), async () => {
    await container.stop();
  });
}
