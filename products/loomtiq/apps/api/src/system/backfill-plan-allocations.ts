import { createInterface } from 'node:readline/promises';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { createDatabase, createPool, loadDotEnv, type AppDatabase } from '@loomtiq/db';
import { reserve } from '@loomtiq/entitlements';
import { createDatabase as createIamDatabase, listOrganizationIds } from '@loomtiq/iam';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { z } from 'zod';
import { allocationBackfillEdit, listActiveUserIds, NAMED_USER } from '@loomtiq/access';
import { listActiveBranchIds, orgScopeResolver } from '@loomtiq/org';
import { orgBusinessToday } from '../business-date';
import { PRODUCT_KEY, SITE_RESOURCE } from '../plan-resources';
import { registeredPermissions } from '../permissions';
import { systemContext, systemPurpose, systemWriteCaller, type SystemEnv } from './system-caller';

/** The audit actor id of the plan backfill. Never change it: audit rows name it. */
export const PLAN_BACKFILL_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2120';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const USAGE = 'Usage: backfill-plan-allocations (--tenant <tenant uuid> | --all) [--yes]';

export interface BackfillArgs {
  readonly tenantId: string | null;
  readonly all: boolean;
  readonly yes: boolean;
}

export function parseBackfillArgs(argv: readonly string[]): BackfillArgs {
  let tenantId: string | null = null;
  let all = false;
  let yes = false;
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] ?? '';
    if (arg === '--all') {
      all = true;
    } else if (arg === '--yes') {
      yes = true;
    } else if (arg === '--tenant') {
      const value = argv[at + 1];
      if (value === undefined || !UUID.test(value)) {
        throw new Error(`--tenant needs the tenant uuid.\n${USAGE}`);
      }
      tenantId = value;
      at += 1;
    } else {
      throw new Error(`Unknown argument ${arg}.\n${USAGE}`);
    }
  }
  if ((tenantId === null) === !all) {
    throw new Error(`Give exactly one of --tenant or --all.\n${USAGE}`);
  }
  return { tenantId, all, yes };
}

/** Where the command will write, with the password masked. */
export function describeTarget(connectionString: string): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL is not a valid connection URL.');
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, '')) || '(default)';
  const user = decodeURIComponent(url.username) || '(default)';
  const password = url.password ? ':****' : '';
  return `host ${url.host}, database ${database}, user ${user}${password}`;
}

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

export interface BackfillIo {
  readonly isTTY: boolean;
  log(line: string): void;
  ask(question: string): Promise<string>;
}

export interface BackfillDeps {
  readonly io: BackfillIo;
  /** Opens the app database and the resolver, runs the callback, and closes them. */
  withDatabase<T>(connectionString: string, run: (env: SystemEnv) => Promise<T>): Promise<T>;
  /** Every tenant: the IAM organisations. */
  allTenants(iamUrl: string): Promise<string[]>;
}

/** The command: name the target and the counts, ask (or take `--yes`), then write each tenant. */
export async function runBackfillCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  deps: BackfillDeps = defaultDeps(),
): Promise<BackfillResult[]> {
  const args = parseBackfillArgs(argv);
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required. The command connects as the app role.');
  }
  let tenants: string[];
  if (args.tenantId) {
    tenants = [args.tenantId];
  } else {
    const iamUrl = env.IAM_DATABASE_URL;
    if (!iamUrl) {
      throw new Error('IAM_DATABASE_URL is required for --all: tenants are the IAM organisations.');
    }
    tenants = await deps.allTenants(iamUrl);
  }
  return deps.withDatabase(databaseUrl, async (system) => {
    deps.io.log(`Target:  ${describeTarget(databaseUrl)}`);
    deps.io.log(`Tenants: ${tenants.length}`);
    for (const tenantId of tenants) {
      const counts = await countBackfillTargets(system, tenantId);
      deps.io.log(
        `  ${tenantId}: ${counts.users} active users, ${counts.sites} active branches to count`,
      );
    }
    if (!args.yes) {
      if (!deps.io.isTTY) {
        throw new Error(
          'Not run: no terminal to confirm on. Check the target above and pass --yes.',
        );
      }
      const answer = await deps.io.ask('Write these allocations? Type "yes" to continue: ');
      if (answer.trim().toLowerCase() !== 'yes') {
        throw new Error('Not run.');
      }
    }
    const results: BackfillResult[] = [];
    for (const tenantId of tenants) {
      const result = await backfillTenant(system, tenantId);
      results.push(result);
      deps.io.log(
        `  ${tenantId}: reserved ${result.users.reserved} of ${result.users.targets} named-user, ` +
          `${result.sites.reserved} of ${result.sites.targets} site`,
      );
    }
    return results;
  });
}

function defaultDeps(): BackfillDeps {
  return {
    io: {
      isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
      log: (line) => {
        console.log(line);
      },
      ask: async (question) => {
        const prompt = createInterface({ input: process.stdin, output: process.stdout });
        try {
          return await prompt.question(question);
        } finally {
          prompt.close();
        }
      },
    },
    withDatabase: async (connectionString, run) => {
      const pool = createPool(connectionString);
      try {
        const db: AppDatabase = createDatabase(pool);
        const resolver: ScopeResolver = orgScopeResolver(db);
        const catalogue = new PermissionCatalogue();
        catalogue.register(registeredPermissions);
        return await run({ db, catalogue, resolver });
      } finally {
        await pool.end();
      }
    },
    allTenants: async (iamUrl) => {
      const { pool, db } = createIamDatabase(iamUrl);
      try {
        return await listOrganizationIds(db);
      } finally {
        await pool.end();
      }
    },
  };
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /backfill-plan-allocations\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  loadDotEnv();
  void runBackfillCli(process.argv.slice(2), process.env).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
