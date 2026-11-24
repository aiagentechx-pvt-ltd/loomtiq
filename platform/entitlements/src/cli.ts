import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { createDatabase, createPool, loadDotEnv } from '@loomtiq/db';
import type { EntitlementRow } from '../infra/repository';
import { applyEntitlement, type ApplyEntitlementInput } from './application/apply';
import { entitlementInputSchema, isBusinessDate, type EntitlementInput } from './domain/plan';

const USAGE = [
  'Usage: apply-entitlement --tenant <tenant uuid> --file <plan.json> --today <YYYY-MM-DD>',
  '         --operator <your name> --operator-id <your uuid> [--yes]',
].join('\n');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALUE_FLAGS = ['tenant', 'file', 'today', 'operator', 'operator-id'] as const;

export interface ApplyArgs {
  readonly tenantId: string;
  readonly file: string;
  /** The tenant's business date. A plan that starts after it is refused. */
  readonly today: string;
  readonly operator: { readonly id: string; readonly label: string };
  /** Apply without asking. Required when no terminal is attached. */
  readonly yes: boolean;
}

/** Reads the command line. Every value is required; nothing is derived or defaulted. */
export function parseApplyArgs(argv: readonly string[]): ApplyArgs {
  const values = new Map<string, string>();
  let yes = false;
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] ?? '';
    if (arg === '--yes') {
      yes = true;
      continue;
    }
    const name = arg.startsWith('--') ? arg.slice(2) : '';
    if (!(VALUE_FLAGS as readonly string[]).includes(name)) {
      throw new Error(`Unknown argument ${arg}.\n${USAGE}`);
    }
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--') || value.trim() === '') {
      throw new Error(`--${name} needs a value.\n${USAGE}`);
    }
    values.set(name, value.trim());
    at += 1;
  }
  const missing = VALUE_FLAGS.filter((name) => !values.has(name));
  if (missing.length > 0) {
    throw new Error(`Missing ${missing.map((name) => `--${name}`).join(', ')}.\n${USAGE}`);
  }
  const tenantId = values.get('tenant') ?? '';
  const operatorId = values.get('operator-id') ?? '';
  const today = values.get('today') ?? '';
  if (!UUID.test(tenantId)) {
    throw new Error('--tenant must be the tenant uuid.');
  }
  if (!UUID.test(operatorId)) {
    throw new Error('--operator-id must be your operator uuid.');
  }
  if (!isBusinessDate(today)) {
    throw new Error('--today must be a date as YYYY-MM-DD.');
  }
  return {
    tenantId,
    file: values.get('file') ?? '',
    today,
    operator: { id: operatorId, label: values.get('operator') ?? '' },
    yes,
  };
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

/** What the operator confirms before anything is written. */
export function applySummary(args: ApplyArgs, plan: EntitlementInput, target: string): string[] {
  const limits = Object.entries(plan.limits)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, limit]) => `${kind} ${limit}`);
  return [
    `Target:   ${target}`,
    `Tenant:   ${args.tenantId}`,
    `Operator: ${args.operator.label} (${args.operator.id})`,
    `Today:    ${args.today}`,
    `Plan:     ${plan.product} ${plan.planCode}, ${plan.state}, from ${plan.validFrom} to ${plan.validTo ?? 'open-ended'}`,
    `Features: ${plan.features.length > 0 ? [...plan.features].sort().join(', ') : '(none)'}`,
    `Limits:   ${limits.length > 0 ? limits.join(', ') : '(none)'}; any other kind is unlimited`,
  ];
}

export interface CliIo {
  readonly isTTY: boolean;
  log(line: string): void;
  ask(question: string): Promise<string>;
}

/** True to go ahead. `--yes` skips the question; without a terminal it is required. */
export async function confirmApply(yes: boolean, io: CliIo): Promise<boolean> {
  if (yes) {
    return true;
  }
  if (!io.isTTY) {
    throw new Error(
      'Not applied: no terminal to confirm on. Check the target above and pass --yes.',
    );
  }
  const answer = await io.ask('Apply this plan? Type "yes" to continue: ');
  return answer.trim().toLowerCase() === 'yes';
}

export interface CliDeps {
  readonly io: CliIo;
  readPlan(file: string): unknown;
  apply(connectionString: string, input: ApplyEntitlementInput): Promise<EntitlementRow>;
}

export async function runApplyEntitlementCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  deps: CliDeps = defaultDeps(),
): Promise<void> {
  const args = parseApplyArgs(argv);
  const parsed = entitlementInputSchema.safeParse(deps.readPlan(args.file));
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (issue) => `  ${issue.path.join('.') || 'file'}: ${issue.message}`,
    );
    throw new Error(`The plan file is not valid.\n${lines.join('\n')}`);
  }
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required. The command connects as the app role.');
  }
  for (const line of applySummary(args, parsed.data, describeTarget(connectionString))) {
    deps.io.log(line);
  }
  if (!(await confirmApply(args.yes, deps.io))) {
    throw new Error('Not applied.');
  }
  const row = await deps.apply(connectionString, {
    tenantId: args.tenantId,
    operator: args.operator,
    plan: parsed.data,
    today: args.today,
  });
  deps.io.log(
    `Applied plan ${row.planCode} (${row.state}) for ${row.product} to tenant ${args.tenantId}, version ${row.version}.`,
  );
}

function defaultDeps(): CliDeps {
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
    readPlan: (file) => JSON.parse(readFileSync(file, 'utf8')) as unknown,
    apply: async (connectionString, input) => {
      const pool = createPool(connectionString);
      try {
        return await applyEntitlement(createDatabase(pool), input);
      } finally {
        await pool.end();
      }
    },
  };
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && /cli\.(ts|js|mjs|cjs)$/.test(entry));
}

if (isDirectRun()) {
  loadDotEnv();
  void runApplyEntitlementCli(process.argv.slice(2), process.env).then(
    () => {
      process.exit(0);
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
