import { Logger, type Provider } from '@nestjs/common';
import type { IdentityDirectory } from '@loomtiq/access';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { AppEnv } from '../env';
import { cachedTenantList, TENANT_LIST_REFRESH_MS } from './cached-tenants';
import { productTenants } from './product-tenants';
import { SIGN_IN_EVENT_ACTOR_ID, SignInEventDrain, SignInEventWorker } from './sign-in-events';

export const SIGN_IN_EVENT_DRAIN = Symbol('SIGN_IN_EVENT_DRAIN');
export const SIGN_IN_EVENT_WORKER = Symbol('SIGN_IN_EVENT_WORKER');

/** The pass uses one connection, and borrows one more for each scope read. */
const SIGN_IN_EVENT_POOL_MAX = 2;

const logger = new Logger('sign-in-events');

interface SignInEventSetup {
  readonly catalogue: PermissionCatalogue;
  readonly injectedResolver: ScopeResolver | undefined;
  readonly identity: IdentityDirectory;
  /**
   * Either the tenants themselves (a test names them), or IAM's organisations, of which only those
   * with a loomtiq user are tenants: IAM serves other products too.
   */
  readonly tenantSource:
    (() => Promise<readonly string[]>) | { organisations: () => Promise<readonly string[]> };
  readonly intervalMs: number;
}

/** The sign-in event drain has its own small pool, closed by its worker after the last pass. */
export function signInEventProviders(env: AppEnv, setup: SignInEventSetup): Provider[] {
  const { catalogue, injectedResolver, identity, tenantSource, intervalMs } = setup;
  const pool = createPool(env.DATABASE_URL, SIGN_IN_EVENT_POOL_MAX);
  const db = createDatabase(pool);
  const tenants =
    typeof tenantSource === 'function'
      ? tenantSource
      : cachedTenantList(
          productTenants(db, SIGN_IN_EVENT_ACTOR_ID, tenantSource.organisations),
          TENANT_LIST_REFRESH_MS,
          Date.now,
        );
  const drain = new SignInEventDrain(
    { db, catalogue, resolver: injectedResolver ?? orgScopeResolver(db) },
    identity,
    tenants,
    (message, error) => {
      logger.error(`${message} ${error instanceof Error ? error.message : String(error)}`);
    },
  );
  const worker = new SignInEventWorker(drain, intervalMs, () => pool.end());
  return [
    { provide: SIGN_IN_EVENT_DRAIN, useValue: drain },
    { provide: SIGN_IN_EVENT_WORKER, useValue: worker },
  ];
}
