import { type PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { reserve } from '@loomtiq/entitlements';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { z } from 'zod';
import { allocationBackfillEdit, listActiveUserIds, NAMED_USER } from '@loomtiq/access';
import { listActiveBranchIds } from '@loomtiq/org';
import { orgBusinessToday } from '../business-date';
import { PRODUCT_KEY, SITE_RESOURCE } from '../plan-resources';
import { systemContext, systemPurpose, systemWriteCaller, type SystemEnv } from './system-caller';
import { runWhenStarted, type TenantCommand } from './tenant-command';

/** The audit actor id of the plan backfill. Never change it: audit rows name it. */
export const PLAN_BACKFILL_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2120';

export interface BackfillCounts {
  /** Active users, each of whom should hold a named-user seat. */
  readonly users: number;
  /** Active branches, each of which should hold a site. */
  readonly sites: number;
}

export interface BackfillResult {
  readonly users: { readonly targets: number; readonly reserved: number };
  readonly sites: { readonly targets: number; readonly reserved: number };
}

function purposeFor(catalogue: PermissionCatalogue) {
  return systemPurpose(catalogue, {
    id: PLAN_BACKFILL_ACTOR_ID,
    name: 'plan backfill',
    keys: [permissionKey(allocationBackfillEdit)],
  });
}

/** What a run would reserve for, without writing. */
export async function countBackfillTargets(
  env: SystemEnv,
  tenantId: string,
): Promise<BackfillCounts> {
  const context = systemContext(env, purposeFor(env.catalogue), tenantId);
  return withScopedTransaction(env.db, context.auth, env.resolver, async (tx) => ({
    users: (await listActiveUserIds(tx)).length,
    sites: (await listActiveBranchIds(tx)).length,
  }));
}

interface BackfillRecord {
  id: string;
  version: number;
  updatedAt: Date;
  updatedBy: string;
  result: BackfillResult;
}

/**
 * Gives every active user a `named-user` seat and every active branch a `site` in the plan
 * ledger, in one audited write under the system actor `plan backfill`. A user or branch made
 * before plans existed holds nothing, so a plan with limits would under-count it.
 *
 * It is safe to run again: `reserve` does nothing for a subject that already holds a unit, so a
 * second run reserves 0. A plan that is full or not active refuses the whole run (ENT-001 or
 * ENT-002) and writes nothing: raise the limit, or apply the plan after the backfill.
 */
export async function backfillTenant(env: SystemEnv, tenantId: string): Promise<BackfillResult> {
  const purpose = purposeFor(env.catalogue);
  const caller = await systemWriteCaller(env, purpose, tenantId);
  const today = await orgBusinessToday()(
    { db: env.db, auth: caller.auth, resolver: env.resolver },
    null,
  );
  const command: WriteCommand<object, BackfillRecord> = {
    module: 'access',
    entity: 'allocation_backfill',
    permission: { kind: 'catalogue', key: permissionKey(allocationBackfillEdit) },
    schema: z.object({}),
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const users = await listActiveUserIds(session.tx);
      const sites = await listActiveBranchIds(session.tx);
      let reservedUsers = 0;
      for (const subject of users) {
        const done = await reserve(session.tx, {
          product: PRODUCT_KEY,
          kind: NAMED_USER,
          subject,
          today,
        });
        reservedUsers += done.allocated ? 1 : 0;
      }
      let reservedSites = 0;
      for (const subject of sites) {
        const done = await reserve(session.tx, {
          product: PRODUCT_KEY,
          kind: SITE_RESOURCE,
          subject,
          today,
        });
        reservedSites += done.allocated ? 1 : 0;
      }
      return {
        id: tenantId,
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.stamp.actorId,
        result: {
          users: { targets: users.length, reserved: reservedUsers },
          sites: { targets: sites.length, reserved: reservedSites },
        },
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'allocation_backfill',
        entityId: tenantId,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'users_reserved', after: record.result.users.reserved },
          { field: 'sites_reserved', after: record.result.sites.reserved },
        ],
      },
    ],
    toData: (record) => record.result,
  };
  const written = await executeWrite(caller, command, {});
  return written.data as BackfillResult;
}

export const planBackfillCommand: TenantCommand<BackfillResult> = {
  name: 'backfill-plan-allocations',
  question: 'Write these allocations?',
  preview: async (system, tenantId) => {
    const counts = await countBackfillTargets(system, tenantId);
    return `${counts.users} active users, ${counts.sites} active branches to count`;
  },
  run: backfillTenant,
  describeResult: ({ users, sites }) =>
    `reserved ${users.reserved} of ${users.targets} named-user, ` +
    `${sites.reserved} of ${sites.targets} site`,
};

runWhenStarted(planBackfillCommand);
