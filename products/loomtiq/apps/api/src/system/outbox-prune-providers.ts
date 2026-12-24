import type { Provider } from '@nestjs/common';
import { permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool } from '@loomtiq/db';
import { readNeededEventIds } from '@loomtiq/integration';
import { outboxEventSave, pruneOutboxEvents } from '@loomtiq/inventory';
import { orgScopeResolver } from '@loomtiq/org';
import {
  OUTBOX_RETENTION_DAYS_DEFAULT,
  PRUNE_INTERVAL_MINUTES_DEFAULT,
  PRUNE_MAX_PER_TENANT_DEFAULT,
  type AppEnv,
} from '../env';
import { OutboxPruner, type OutboxPrunerDeps } from './outbox-pruner';
import { PassWorker } from './pass-worker';
import { systemPurpose, systemWriteCaller, type SystemEnv } from './system-caller';

/** The audit actor id of the outbox pruning. Never change it: audit rows name it. */
export const OUTBOX_PRUNER_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2110';

export const OUTBOX_PRUNE_WORKER = Symbol('OUTBOX_PRUNE_WORKER');

/** A pass uses one connection, and borrows one more for each scope read. */
const PRUNE_POOL_MAX = 2;
const MILLISECONDS_PER_MINUTE = 60_000;
const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * One tenant's pruning, as a system caller that sees all its branches, the inactive ones too: the
 * connection of a branch it could not see would not be asked what it still needs.
 */
export function outboxTenantPruner(
  env: SystemEnv,
  limits: { readonly retentionDays: number; readonly maxRowsPerTenant: number },
  now: () => Date = () => new Date(),
): OutboxPrunerDeps['pruneTenant'] {
  const purpose = systemPurpose(env.catalogue, {
    id: OUTBOX_PRUNER_ACTOR_ID,
    name: 'outbox pruning',
    keys: [permissionKey(outboxEventSave)],
  });
  return async (tenantId, stop) =>
    pruneOutboxEvents(await systemWriteCaller(env, purpose, tenantId), {
      postedBefore: new Date(now().getTime() - limits.retentionDays * MILLISECONDS_PER_DAY),
      limit: limits.maxRowsPerTenant,
      neededEventIds: readNeededEventIds,
      stop,
    });
}

type PruneSettings = Pick<
  AppEnv,
  | 'DATABASE_URL'
  | 'OUTBOX_RETENTION_DAYS'
  | 'OUTBOX_PRUNE_INTERVAL_MINUTES'
  | 'OUTBOX_PRUNE_MAX_PER_TENANT'
>;

/** The pruner has its own small pool, which its worker closes after the last pass. */
export function outboxPruneProviders(
  env: PruneSettings,
  {
    catalogue,
    tenants,
  }: {
    readonly catalogue: PermissionCatalogue;
    readonly tenants: () => Promise<readonly string[]>;
  },
): Provider[] {
  const pool = createPool(env.DATABASE_URL, PRUNE_POOL_MAX);
  const db = createDatabase(pool);
  const pruner = new OutboxPruner({
    tenants,
    pruneTenant: outboxTenantPruner(
      { db, catalogue, resolver: orgScopeResolver(db) },
      {
        retentionDays: env.OUTBOX_RETENTION_DAYS ?? OUTBOX_RETENTION_DAYS_DEFAULT,
        maxRowsPerTenant: env.OUTBOX_PRUNE_MAX_PER_TENANT ?? PRUNE_MAX_PER_TENANT_DEFAULT,
      },
    ),
  });
  const intervalMinutes = env.OUTBOX_PRUNE_INTERVAL_MINUTES ?? PRUNE_INTERVAL_MINUTES_DEFAULT;
  const worker = new PassWorker(pruner, {
    name: 'outbox-prune',
    intervalMs: intervalMinutes * MILLISECONDS_PER_MINUTE,
    onStop: () => pool.end(),
  });
  return [{ provide: OUTBOX_PRUNE_WORKER, useValue: worker }];
}
