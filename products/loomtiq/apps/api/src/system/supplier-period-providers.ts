import { Logger, type Provider } from '@nestjs/common';
import { permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import {
  projectSupplierPeriods,
  rebuildSupplierPeriods,
  supplierPeriodSave,
} from '@loomtiq/quality';
import type { AppEnv } from '../env';
import { PassWorker, type PassJob } from './pass-worker';
import { systemPurpose, systemWriteCaller, type SystemEnv } from './system-caller';

/** The audit actor id of the supplier figures. Never change it: audit rows name it. */
export const SUPPLIER_PERIOD_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2111';

export const SUPPLIER_PERIOD_WORKER = Symbol('SUPPLIER_PERIOD_WORKER');

/** A pass uses one connection, and borrows one more for each scope read. */
const PROJECTION_POOL_MAX = 2;
const PROJECTION_INTERVAL_MS = 60_000;

const logger = new Logger('supplier-figures');

export interface SupplierPeriodPassDeps {
  /** Every tenant that may hold quality events. */
  readonly tenants: () => Promise<readonly string[]>;
  readonly projectTenant: (tenantId: string, stop: AbortSignal) => Promise<unknown>;
}

const purposeFor = (catalogue: PermissionCatalogue) =>
  systemPurpose(catalogue, {
    id: SUPPLIER_PERIOD_ACTOR_ID,
    name: 'supplier figures',
    keys: [permissionKey(supplierPeriodSave)],
  });

/** Brings one tenant's supplier figures up to date, as a system caller that sees all its branches. */
export function supplierPeriodProjector(env: SystemEnv): SupplierPeriodPassDeps['projectTenant'] {
  const purpose = purposeFor(env.catalogue);
  return async (tenantId, stop) =>
    projectSupplierPeriods(await systemWriteCaller(env, purpose, tenantId), { from: 'new', stop });
}

/** Makes one tenant's supplier figures again from its first event, as the same system caller. */
export function supplierPeriodRebuilder(env: SystemEnv): (tenantId: string) => Promise<number> {
  const purpose = purposeFor(env.catalogue);
  const neverStopped = new AbortController().signal;
  return async (tenantId) =>
    rebuildSupplierPeriods(await systemWriteCaller(env, purpose, tenantId), neverStopped);
}

/** One pass over every tenant. A tenant that fails is logged with its id, and the pass goes on. */
export function supplierPeriodPass({ tenants, projectTenant }: SupplierPeriodPassDeps): PassJob {
  const stopping = new AbortController();
  return {
    stop: () => {
      stopping.abort();
    },
    runOnce: async () => {
      for (const tenantId of await tenants()) {
        if (stopping.signal.aborted) {
          return;
        }
        try {
          await projectTenant(tenantId, stopping.signal);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          logger.error(`The supplier figures of tenant ${tenantId} are not up to date. ${reason}`);
        }
      }
    },
  };
}

/** The pass has its own small pool, which its worker closes after the last pass. */
export function supplierPeriodProviders(
  env: Pick<AppEnv, 'DATABASE_URL'>,
  {
    catalogue,
    tenants,
  }: {
    readonly catalogue: PermissionCatalogue;
    readonly tenants: SupplierPeriodPassDeps['tenants'];
  },
): Provider[] {
  const pool = createPool(env.DATABASE_URL, PROJECTION_POOL_MAX);
  const db = createDatabase(pool);
  const pass = supplierPeriodPass({
    tenants,
    projectTenant: supplierPeriodProjector({ db, catalogue, resolver: orgScopeResolver(db) }),
  });
  const worker = new PassWorker(pass, {
    name: 'supplier-figures',
    intervalMs: PROJECTION_INTERVAL_MS,
    onStop: () => pool.end(),
  });
  return [{ provide: SUPPLIER_PERIOD_WORKER, useValue: worker }];
}
