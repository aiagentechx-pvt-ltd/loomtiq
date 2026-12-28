import { createInterface } from 'node:readline/promises';
import { createDatabase, createPool, loadDotEnv } from '@loomtiq/db';
import { createDatabase as createIamDatabase, listOrganizationIds } from '@loomtiq/iam';
import { orgScopeResolver } from '@loomtiq/org';
import { describeTarget } from '../system/backfill-plan-allocations';
import { PACKS_ROOT, startingEdition, type Edition } from '../modules/edition';
import { resolveSeedActor, seedDemo, SEED_INDUSTRY_ID, type SeedDemoInput } from './seed';
import { PAINTS_INDUSTRY_ID, seedPaints } from './seed-paints';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USAGE =
  'Usage: demo-seed [--tenant-id <uuid> --user-id <uuid>] [--yes]\n' +
  'After pnpm demo:reset, start IAM and the API, sign in once, then run this.';

export interface SeedCliArgs {
  readonly tenantId: string | null;
  readonly userId: string | null;
  readonly yes: boolean;
}

export function parseSeedArgs(argv: readonly string[]): SeedCliArgs {
  let tenantId: string | null = null;
  let userId: string | null = null;
  let yes = false;
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] ?? '';
    // `pnpm demo:seed -- --yes` passes the end-of-options marker through.
    if (arg === '--') {
      continue;
    }
    if (arg === '--yes') {
      yes = true;
    } else if (arg === '--tenant-id' || arg === '--user-id') {
      const value = argv[at + 1];
      if (value === undefined || !UUID.test(value)) {
        throw new Error(`${arg} needs a uuid.\n${USAGE}`);
      }
      if (arg === '--tenant-id') {
        tenantId = value;
      } else {
        userId = value;
      }
      at += 1;
    } else {
      throw new Error(`Unknown argument ${arg}.\n${USAGE}`);
    }
  }
  return { tenantId, userId, yes };
}

interface SeedCliIo {
  readonly isTTY: boolean;
  log(line: string): void;
  ask(question: string): Promise<string>;
}

/** The seed whose data fits the edition; for any other edition the command stops. */
function seedOf(edition: Edition): (input: SeedDemoInput, io: SeedCliIo) => Promise<void> {
  if (edition.industry.id === PAINTS_INDUSTRY_ID) {
    return async (input, io) => {
      const seeded = await seedPaints(input);
      io.log(`Organisation: ${seeded.organisationId}`);
      io.log(`Company:      ${seeded.companyId}`);
      io.log(`Branch:       ${seeded.branchId}`);
    };
  }
  if (edition.industry.id === SEED_INDUSTRY_ID) {
    return async (input, io) => logSeedResult(io, await seedDemo(input));
  }
  throw new Error(
    `There is no demo seed for ${edition.industry.id}, only for ${SEED_INDUSTRY_ID} and ${PAINTS_INDUSTRY_ID}. Nothing was written.`,
  );
}

/** Refuses an edition no seed is for, then prints the target, confirms, resolves the owner, and runs the demo seed. */
export async function runSeedCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: SeedCliIo = defaultIo(),
): Promise<void> {
  const args = parseSeedArgs(argv);
  const { edition } = startingEdition(env.EDITION, PACKS_ROOT);
  // The seeds check this too, but only after the confirmation and the first connection.
  const seed = seedOf(edition);
  const databaseUrl = requireDatabaseUrl(env);
  await confirmTarget(io, args.yes, databaseUrl);
  await withAppDatabase(databaseUrl, async (db) => {
    const actor = await resolveSeedActor({
      db,
      organisationIds: () => listIamOrganisations(env),
      ...(args.tenantId ? { tenantId: args.tenantId } : {}),
      ...(args.userId ? { userId: args.userId } : {}),
    });
    io.log(`Actor:  tenant ${actor.tenantId}, user ${actor.userId}`);
    const input = {
      db,
      resolver: orgScopeResolver(db),
      tenantId: actor.tenantId,
      userId: actor.userId,
      edition,
    };
    await seed(input, io);
  });
}

function requireDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required. The command connects as the app role.');
  }
  return databaseUrl;
}

async function confirmTarget(io: SeedCliIo, yes: boolean, databaseUrl: string): Promise<void> {
  io.log(`Target: ${describeTarget(databaseUrl)}`);
  if (yes) {
    return;
  }
  if (!io.isTTY) {
    throw new Error('Not run: no terminal to confirm on. Check the target above and pass --yes.');
  }
  const answer = await io.ask('Seed the demo tenant? Type "yes" to continue: ');
  if (answer.trim().toLowerCase() !== 'yes') {
    throw new Error('Not run.');
  }
}

async function listIamOrganisations(env: NodeJS.ProcessEnv): Promise<readonly string[]> {
  const iamUrl = env.IAM_DATABASE_URL;
  if (!iamUrl) {
    throw new Error(
      'IAM_DATABASE_URL is required to find the development owner, or pass --tenant-id and --user-id.',
    );
  }
  const iam = createIamDatabase(iamUrl);
  try {
    return await listOrganizationIds(iam.db);
  } finally {
    await iam.pool.end();
  }
}

async function withAppDatabase(
  databaseUrl: string,
  run: (db: ReturnType<typeof createDatabase>) => Promise<void>,
): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    await run(createDatabase(pool));
  } finally {
    await pool.end();
  }
}

function logSeedResult(io: SeedCliIo, result: Awaited<ReturnType<typeof seedDemo>>): void {
  io.log(`Organisation: ${result.organisationId}`);
  io.log(`Company:      ${result.companyId}`);
  io.log(`Branch:       ${result.branchId}`);
  for (const [code, supplierId] of Object.entries(result.supplierIds)) {
    io.log(`Supplier ${code}: ${supplierId}`);
  }
  io.log(`Purchase orders: ${result.purchaseOrderIds.join(', ')}`);
  io.log(`Expected receipts: ${result.expectedReceiptIds.join(', ')}`);
}

function defaultIo(): SeedCliIo {
  return {
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
    ask: async (question) => {
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await prompt.question(question);
      } finally {
        prompt.close();
      }
    },
  };
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /demo-seed\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  loadDotEnv();
  void runSeedCli(process.argv.slice(2), process.env).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    },
  );
}
