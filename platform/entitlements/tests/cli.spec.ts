import type { EntitlementRow } from '../infra/repository';
import type { ApplyEntitlementInput } from '../src/application/apply';
import {
  confirmApply,
  describeTarget,
  parseApplyArgs,
  runApplyEntitlementCli,
  type CliIo,
} from '../src/cli';

const tenant = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const operatorId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';
const url = 'postgresql://loomtiq_app:s3cret-pass@db.internal:5432/loomtiq';

const argv = [
  '--tenant',
  tenant,
  '--file',
  'plan.json',
  '--today',
  '2026-11-22',
  '--operator',
  'A. Rao',
  '--operator-id',
  operatorId,
];

const planFile = {
  product: 'loomtiq',
  planCode: 'starter',
  features: ['food-ops', 'core'],
  limits: { site: 12, 'named-user': 50 },
  validFrom: '2026-11-01',
  validTo: null,
  state: 'active',
};

function io(isTTY: boolean, answer = ''): CliIo & { lines: string[]; asked: number } {
  const lines: string[] = [];
  return {
    isTTY,
    lines,
    asked: 0,
    log(line) {
      lines.push(line);
    },
    ask() {
      this.asked += 1;
      return Promise.resolve(answer);
    },
  };
}

function run(extra: readonly string[], terminal: ReturnType<typeof io>) {
  const applied: ApplyEntitlementInput[] = [];
  const done = runApplyEntitlementCli(
    [...argv, ...extra],
    { DATABASE_URL: url },
    {
      io: terminal,
      readPlan: () => planFile,
      apply: (_connection, input) => {
        applied.push(input);
        return Promise.resolve({
          planCode: input.plan.planCode,
          state: input.plan.state,
          product: input.plan.product,
          version: 2,
        } as EntitlementRow);
      },
    },
  );
  return { done, applied };
}

describe('apply-entitlement arguments', () => {
  it('reads every value and the --yes flag', () => {
    expect(parseApplyArgs([...argv, '--yes'])).toEqual({
      tenantId: tenant,
      file: 'plan.json',
      today: '2026-11-22',
      operator: { id: operatorId, label: 'A. Rao' },
      yes: true,
    });
    expect(parseApplyArgs(argv).yes).toBe(false);
  });

  it('requires the operator id and does not derive it from the name', () => {
    const withoutId = argv.slice(0, -2);
    expect(() => parseApplyArgs(withoutId)).toThrow(/Missing --operator-id/);
  });

  it.each([
    ['--operator-id', 'A. Rao', /operator-id must be/],
    ['--tenant', 'acme', /tenant must be/],
    ['--today', '22/11/2026', /today must be/],
  ])('refuses a bad %s', (flag, value, message) => {
    const changed = [...argv];
    changed[changed.indexOf(flag) + 1] = value;
    expect(() => parseApplyArgs(changed)).toThrow(message);
  });

  it('refuses a flag with no value and an unknown flag', () => {
    expect(() => parseApplyArgs(['--tenant', '--file', 'plan.json'])).toThrow(
      /--tenant needs a value/,
    );
    expect(() => parseApplyArgs([...argv, '--force'])).toThrow(/Unknown argument --force/);
  });
});

describe('apply-entitlement guard', () => {
  it('shows the target without the password', () => {
    const target = describeTarget(url);
    expect(target).toBe('host db.internal:5432, database loomtiq, user loomtiq_app:****');
    expect(target).not.toContain('s3cret');
  });

  it('prints the target, tenant, operator and plan before writing', async () => {
    const terminal = io(false);
    const { done, applied } = run(['--yes'], terminal);
    await done;
    const printed = terminal.lines.join('\n');
    expect(printed).toContain('db.internal:5432, database loomtiq');
    expect(printed).not.toContain('s3cret');
    expect(printed).toContain(tenant);
    expect(printed).toContain(`A. Rao (${operatorId})`);
    expect(printed).toContain('loomtiq starter, active, from 2026-11-01 to open-ended');
    expect(printed).toContain('core, food-ops');
    expect(printed).toContain('named-user 50, site 12');
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({
      tenantId: tenant,
      today: '2026-11-22',
      operator: { id: operatorId, label: 'A. Rao' },
    });
  });

  it('refuses without --yes when no terminal is attached, and writes nothing', async () => {
    const terminal = io(false);
    const { done, applied } = run([], terminal);
    await expect(done).rejects.toThrow(/pass --yes/);
    expect(applied).toHaveLength(0);
    expect(terminal.lines.join('\n')).toContain(tenant);
  });

  it('asks on a terminal and writes only on "yes"', async () => {
    const declined = io(true, 'y');
    const first = run([], declined);
    await expect(first.done).rejects.toThrow('Not applied.');
    expect(declined.asked).toBe(1);
    expect(first.applied).toHaveLength(0);

    const accepted = io(true, ' YES ');
    const second = run([], accepted);
    await second.done;
    expect(second.applied).toHaveLength(1);
  });

  it('does not ask when --yes is given', async () => {
    const terminal = io(true);
    await expect(confirmApply(true, terminal)).resolves.toBe(true);
    expect(terminal.asked).toBe(0);
  });
});
