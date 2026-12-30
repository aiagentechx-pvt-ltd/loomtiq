import { basename } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { isUuid, PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, loadDotEnv } from '@loomtiq/db';
import { createDatabase as createIamDatabase, listOrganizationIds } from '@loomtiq/iam';
import { orgScopeResolver } from '@loomtiq/org';
import { registeredPermissions } from '../permissions';
import type { SystemEnv } from './system-caller';

export interface TenantCommandArgs {
  readonly tenantId: string | null;
  readonly all: boolean;
  readonly yes: boolean;
}

/** Reads which tenants to run for. `name` is the command's own, for the usage line. */
export function parseTenantCommandArgs(name: string, argv: readonly string[]): TenantCommandArgs {
  const usage = `Usage: ${name} (--tenant <tenant uuid> | --all) [--yes]`;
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
      if (value === undefined || !isUuid(value)) {
        throw new Error(`--tenant needs the tenant uuid.\n${usage}`);
      }
      tenantId = value;
      at += 1;
    } else {
      throw new Error(`Unknown argument ${arg}.\n${usage}`);
    }
  }
  if ((tenantId === null) === !all) {
    throw new Error(`Give exactly one of --tenant or --all.\n${usage}`);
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

/** How a command talks to the operator. */
export interface CommandIo {
  readonly isTTY: boolean;
  log(line: string): void;
  ask(question: string): Promise<string>;
}

export interface TenantCommandDeps {
  readonly io: CommandIo;
  /** Opens the app database and the resolver, runs the callback, and closes them. */
  withDatabase<T>(connectionString: string, run: (env: SystemEnv) => Promise<T>): Promise<T>;
  /** Every tenant: the IAM organisations. */
  allTenants(iamUrl: string): Promise<string[]>;
}

/** A command that an operator starts on the server, for one tenant or for all of them. */
export interface TenantCommand<TResult> {
  /** Also its file name and its entry in `webpack.config.js`: under another name it does not start. */
  readonly name: string;
  /** The question to confirm. `Type "yes" to continue` is added to it. */
  readonly question: string;
  /** What a run would do in a tenant. It writes nothing. */
  readonly preview: (system: SystemEnv, tenantId: string) => Promise<string>;
  readonly run: (system: SystemEnv, tenantId: string) => Promise<TResult>;
  readonly describeResult: (result: TResult) => string;
}

async function tenantsOf(
  args: TenantCommandArgs,
  env: NodeJS.ProcessEnv,
  deps: TenantCommandDeps,
): Promise<string[]> {
  if (args.tenantId) {
    return [args.tenantId];
  }
  if (!env.IAM_DATABASE_URL) {
    throw new Error('IAM_DATABASE_URL is required for --all: tenants are the IAM organisations.');
  }
  return deps.allTenants(env.IAM_DATABASE_URL);
}

export async function confirm(io: CommandIo, question: string): Promise<void> {
  if (!io.isTTY) {
    throw new Error('Not run: no terminal to confirm on. Check the target above and pass --yes.');
  }
  const answer = await io.ask(`${question} Type "yes" to continue: `);
  if (answer.trim().toLowerCase() !== 'yes') {
    throw new Error('Not run.');
  }
}

/** Names the target and what would happen, asks (or takes `--yes`), then runs for each tenant. */
export async function runTenantCommand<TResult>(
  command: TenantCommand<TResult>,
  { argv, env }: Pick<NodeJS.Process, 'argv' | 'env'>,
  deps: TenantCommandDeps = defaultDeps(),
): Promise<TResult[]> {
  const args = parseTenantCommandArgs(command.name, argv);
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required. The command connects as the app role.');
  }
  const tenants = await tenantsOf(args, env, deps);
  return deps.withDatabase(databaseUrl, async (system) => {
    deps.io.log(`Target:  ${describeTarget(databaseUrl)}`);
    deps.io.log(`Tenants: ${tenants.length}`);
    for (const tenantId of tenants) {
      deps.io.log(`  ${tenantId}: ${await command.preview(system, tenantId)}`);
    }
    if (!args.yes) {
      await confirm(deps.io, command.question);
    }
    const results: TResult[] = [];
    for (const tenantId of tenants) {
      const result = await command.run(system, tenantId);
      results.push(result);
      deps.io.log(`  ${tenantId}: ${command.describeResult(result)}`);
    }
    return results;
  });
}

export function terminalIo(): CommandIo {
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

function defaultDeps(): TenantCommandDeps {
  return {
    io: terminalIo(),
    withDatabase: async (connectionString, run) => {
      const pool = createPool(connectionString);
      try {
        const db = createDatabase(pool);
        const catalogue = new PermissionCatalogue();
        catalogue.register(registeredPermissions);
        return await run({ db, catalogue, resolver: orgScopeResolver(db) });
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

/** A failed query names its reason only in the cause, so each cause is printed too. */
export function messageWithCauses(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.cause === undefined
    ? error.message
    : `${error.message}\nCause: ${messageWithCauses(error.cause)}`;
}

/** Runs the command when its own file is what node was started with, and ends the process. */
export function runWhenStarted<TResult>(command: TenantCommand<TResult>): void {
  const started = basename(process.argv[1] ?? '').replace(/\.(ts|js|mjs|cjs)$/, '');
  if (started !== command.name) {
    return;
  }
  loadDotEnv();
  void runTenantCommand(command, { argv: process.argv.slice(2), env: process.env }).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      process.stderr.write(`${messageWithCauses(error)}\n`);
      process.exit(1);
    },
  );
}
