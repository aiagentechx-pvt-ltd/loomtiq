import { APP_ROLE } from '@loomtiq/db';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { DrizzleDataSource } from '@dbos-inc/drizzle-datasource';
import { JOBS_SCHEMA } from './constants';

/**
 * Create or upgrade the `dbos` schema and grant it to the runtime role.
 * Call it from the migration step with the migration connection string. The
 * API process does not run this DDL and starts with `runMigrations: false`.
 */
export async function migrateJobsSchema(
  migrationUrl: string,
  applicationRole: string = APP_ROLE,
): Promise<void> {
  await DBOS.migrate(migrationUrl, { schemaName: JOBS_SCHEMA, applicationRole });
  await DrizzleDataSource.initializeDBOSSchema({ connectionString: migrationUrl }, JOBS_SCHEMA, {
    applicationRole,
  });
}
