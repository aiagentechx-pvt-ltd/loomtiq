import {
  withTenantTransaction,
  type AppDatabase,
  type TenantTransactionContext,
} from '@loomtiq/db';
import { DrizzleDataSource } from '@dbos-inc/drizzle-datasource';
import { workflowPayload } from './payload';

/**
 * The Drizzle datasource DBOS uses for exactly-once steps. It runs on the
 * pool `startJobs` was given. `startJobs` installs it and `stopJobs` clears it.
 */
let dataSource: DrizzleDataSource<AppDatabase> | null = null;

export function installDataSource(source: DrizzleDataSource<AppDatabase> | null): void {
  dataSource = source;
}

/**
 * Session scope of a durable step. Ids only, so it may travel in a workflow
 * input. Empty id lists match no branch-owned or company-owned row.
 */
export interface JobScope {
  tenantId: string;
  userId: string;
  branchIds?: readonly string[];
  companyIds?: readonly string[];
}

/**
 * A DBOS transaction step. The tenant session settings are the first statement,
 * so the business write and DBOS's step-completion row commit together and a
 * crash cannot leave one without the other. A plain step that opens its own
 * scoped transaction commits first and records afterwards, so a crash between
 * the two runs the write again. A step that skips the scope sees no tenant rows.
 * Call it while registering workflows, inside the `register` callback of `startJobs`.
 */
export function tenantTransaction<Args extends unknown[], Result>(
  name: string,
  fn: (tx: AppDatabase, ...args: Args) => Promise<Result>,
): (scope: JobScope, ...args: Args) => Promise<Result> {
  const source = dataSource;
  if (source === null) {
    throw new Error('Jobs are not started. Register workflows inside the startJobs callback.');
  }
  return source.registerTransaction(
    async (scope: JobScope, ...args: Args) => {
      const checked = workflowPayload('input', {
        tenantId: scope.tenantId,
        userId: scope.userId,
        branchIds: scope.branchIds ?? [],
        companyIds: scope.companyIds ?? [],
      });
      const context: TenantTransactionContext = checked;
      // On the open DBOS transaction this is a savepoint: the settings are
      // transaction-local, so they stay for the rest of the step.
      return withTenantTransaction(source.client, context, (tx) => fn(tx, ...args));
    },
    { name },
  );
}
