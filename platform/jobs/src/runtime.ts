import type { AppDatabase } from '@loomtiq/db';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { DrizzleDataSource } from '@dbos-inc/drizzle-datasource';
import type { Pool } from 'pg';
import { JOBS_DATASOURCE_NAME, JOBS_SCHEMA } from './constants';
import { installDataSource } from './datasource';

/** The names the host gives its jobs. Every field is required and none may be blank. */
export interface JobsIdentity {
  /** One application name so every API process shares the `dbos` schema rows. */
  applicationName: string;
  /**
   * Code generation for workflow recovery. Changing the step sequence of a workflow that may
   * still be running needs a new function name, not an edit. Bump this only when every process
   * should stop recovering the previous generation. See CONVENTIONS.md.
   */
  applicationVersion: string;
  /**
   * One in-process executor. A restarted API recovers the workflows tagged with this id, so it
   * must not change from boot to boot.
   */
  executorId: string;
}

export interface StartJobsOptions {
  /** The host's job names, from its configuration. */
  identity: JobsIdentity;
  /** The API's runtime-role pool. The runtime borrows it and never closes it. */
  pool: Pool;
  /** Registers workflows, steps, and queues. Runs before the runtime launches. */
  register: () => void;
  /** Queues to create after launch, with the number of jobs each runs at once. */
  queues?: Readonly<Record<string, number>>;
}

export function isJobsStarted(): boolean {
  return DBOS.isInitialized();
}

/**
 * Starts DBOS inside the API process on the shared pool. System tables are in
 * schema `dbos`, created and granted by `migrateJobsSchema`. Pending workflows
 * of this executor resume as part of the launch.
 */
export async function startJobs(options: StartJobsOptions): Promise<void> {
  if (DBOS.isInitialized()) return;
  assertIdentity(options.identity);
  // The datasource receives the pool. It does not open one from a URL.
  installDataSource(
    new DrizzleDataSource<AppDatabase>(JOBS_DATASOURCE_NAME, options.pool, {}, JOBS_SCHEMA, {
      runMigrations: false,
    }),
  );
  try {
    options.register();
    DBOS.setConfig({
      name: options.identity.applicationName,
      applicationVersion: options.identity.applicationVersion,
      executorID: options.identity.executorId,
      systemDatabasePool: options.pool,
      systemDatabaseSchemaName: JOBS_SCHEMA,
      runMigrations: false,
      logLevel: 'error',
    });
    await DBOS.launch();
    for (const [name, workerConcurrency] of Object.entries(options.queues ?? {})) {
      await DBOS.registerQueue(name, { workerConcurrency });
    }
  } catch (error) {
    await stopJobs();
    throw error;
  }
}

/** A job name the host left out fails here, at start-up, instead of tagging workflows with an empty name. */
function assertIdentity(identity: JobsIdentity): void {
  for (const field of ['applicationName', 'applicationVersion', 'executorId'] as const) {
    if (!identity[field]?.trim()) {
      throw new Error(`startJobs needs identity.${field} from the host's configuration.`);
    }
  }
}

/** Stops DBOS and forgets every registration, so `startJobs` can run again. */
export async function stopJobs(): Promise<void> {
  if (DBOS.isInitialized()) {
    await DBOS.shutdown({ deregister: true });
  }
  installDataSource(null);
}
