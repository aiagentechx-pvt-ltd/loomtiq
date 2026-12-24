import { Logger, type Provider } from '@nestjs/common';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool } from '@loomtiq/db';
import type { IntegrationHttpPorts } from '@loomtiq/integration';
import { orgScopeResolver } from '@loomtiq/org';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import type { AppEnv } from '../env';
import { cachedTenantList, TENANT_LIST_REFRESH_MS } from './cached-tenants';
import { ConnectionPass, type ConnectionJob } from './connection-pass';
import { dailyStockCheck, integrationDispatch } from './integration-jobs';
import { PassWorker } from './pass-worker';
import { productTenants } from './product-tenants';

export const INTEGRATION_DISPATCH_WORKER = Symbol('INTEGRATION_DISPATCH_WORKER');
export const STOCK_CHECK_WORKER = Symbol('STOCK_CHECK_WORKER');

const DISPATCH_INTERVAL_MS = 15_000;
const STOCK_CHECK_INTERVAL_MS = 3_600_000;

/** A pass uses one connection, and borrows one more for each scope read. */
const JOB_POOL_MAX = 2;

/** How often each worker runs. 0 starts no timer. */
export interface IntegrationIntervals {
  readonly intervalMs?: number;
  readonly stockCheckIntervalMs?: number;
}

interface IntegrationJobSetup {
  readonly catalogue: PermissionCatalogue;
  readonly organisations: () => Promise<readonly string[]>;
  readonly ports: {
    readonly integration: IntegrationHttpPorts;
    readonly purchasing: PurchasingPorts;
  };
  readonly intervals: IntegrationIntervals | undefined;
}

const logger = new Logger('integration');

/** The job's worker, with its own small pool, which it closes after the last pass. */
function connectionWorker(
  env: AppEnv,
  { catalogue, organisations }: IntegrationJobSetup,
  { job, intervalMs }: { readonly job: ConnectionJob; readonly intervalMs: number },
): PassWorker {
  const { id, name } = job.purpose;
  const pool = createPool(env.DATABASE_URL, JOB_POOL_MAX);
  const db = createDatabase(pool);
  const tenants = cachedTenantList(
    productTenants(db, id, organisations),
    TENANT_LIST_REFRESH_MS,
    Date.now,
  );
  const pass = new ConnectionPass({ db, catalogue, resolver: orgScopeResolver(db) }, tenants, job);
  return new PassWorker(pass, { name, intervalMs, onStop: () => pool.end() });
}

/** The two workers of the file exchange. Without an adapter nothing can be sent, so only the stock check runs. */
export function integrationProviders(env: AppEnv, setup: IntegrationJobSetup): Provider[] {
  const { catalogue, ports, intervals } = setup;
  const stockCheck = {
    provide: STOCK_CHECK_WORKER,
    useValue: connectionWorker(env, setup, {
      job: dailyStockCheck(catalogue, ports.integration),
      intervalMs: intervals?.stockCheckIntervalMs ?? STOCK_CHECK_INTERVAL_MS,
    }),
  };
  if (ports.integration.adapters.length === 0) {
    logger.log('INTEGRATION_FILE_ROOT is not set: no adapter is installed, so nothing is sent.');
    return [stockCheck];
  }
  const dispatch = {
    provide: INTEGRATION_DISPATCH_WORKER,
    useValue: connectionWorker(env, setup, {
      job: integrationDispatch(catalogue, ports),
      intervalMs: intervals?.intervalMs ?? DISPATCH_INTERVAL_MS,
    }),
  };
  return [dispatch, stockCheck];
}
