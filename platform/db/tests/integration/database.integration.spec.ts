import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  createDatabase,
  createPool,
  createProbePool,
  pingPool,
  readSessionSetting,
  uuidv7,
  withTenantTransaction,
} from '../../src';
import { findWorkspaceRoot } from '../../src/env';
import { migrate } from '../../src/migrate';
import type { ModuleRegistration } from '../../src/discover';
import {
  insertWidget,
  migrationTags,
  recreateDatabase,
  showTimeout,
  tableExists,
  tableOwner,
  tryStatement,
} from '../probes.sql-escape';

const execFileAsync = promisify(execFile);
const MAINTENANCE_URL =
  process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const TEST_DATABASE = 'loomtiq_db_test';

function databaseUrl(base: string, database: string, username?: string, password?: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  if (username) {
    url.username = username;
  }
  if (password) {
    url.password = password;
  }
  return url.toString();
}

function writeJournal(
  folder: string,
  entries: Array<{ idx: number; when: number; tag: string }>,
  sql: Record<string, string>,
): void {
  mkdirSync(join(folder, 'meta'), { recursive: true });
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: entries.map((entry) => ({ ...entry, version: '7', breakpoints: true })),
    }),
  );
  for (const [tag, contents] of Object.entries(sql)) {
    writeFileSync(join(folder, `${tag}.sql`), contents);
  }
}

function fixtureModules(root: string): ModuleRegistration[] {
  const alpha = join(root, 'mig-alpha', 'infra', 'migrations');
  const beta = join(root, 'mig-beta', 'infra', 'migrations');
  writeJournal(
    alpha,
    [
      { idx: 0, when: 1_000, tag: '0000_widget' },
      { idx: 1, when: 3_000, tag: '0001_name_check' },
    ],
    {
      '0000_widget': `create table "mig_alpha"."widget" (\n  "id" uuid primary key not null,\n  "name" text not null\n);\n`,
      '0001_name_check': `alter table "mig_alpha"."widget" add constraint "widget_name_not_blank" check (length(btrim("name")) > 0);\n`,
    },
  );
  writeJournal(beta, [{ idx: 0, when: 2_000, tag: '0000_note' }], {
    '0000_note': `create table "mig_beta"."note" (\n  "id" uuid primary key not null\n);\n`,
  });
  return [
    { moduleName: 'mig-alpha', schema: 'mig_alpha', migrationsFolder: alpha },
    { moduleName: 'mig-beta', schema: 'mig_beta', migrationsFolder: beta },
  ];
}

describe('concurrent role setup', () => {
  it('applies migrations on two databases at the same time', async () => {
    const databases = ['loomtiq_db_race_a', 'loomtiq_db_race_b'] as const;
    await Promise.all(databases.map((name) => recreateDatabase(MAINTENANCE_URL, name)));
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-migrate-race-'));
    const modules = fixtureModules(root);
    await Promise.all(
      databases.map(async (name) => {
        const raceMigrationUrl = databaseUrl(MAINTENANCE_URL, name, 'loomtiq', 'loomtiq');
        const raceAppUrl = databaseUrl(MAINTENANCE_URL, name, 'loomtiq_app', 'loomtiq_app');
        const applied = await migrate({
          migrationUrl: raceMigrationUrl,
          appUrl: raceAppUrl,
          modules,
          check: false,
        });
        expect(applied.applied.map((item) => `${item.schema} ${item.tag}`)).toEqual([
          'mig_alpha 0000_widget',
          'mig_beta 0000_note',
          'mig_alpha 0001_name_check',
        ]);
        expect(await tableOwner(raceMigrationUrl, 'mig_alpha', 'widget')).toBe('mig_alpha_owner');
        expect(await tableOwner(raceMigrationUrl, 'mig_beta', 'note')).toBe('mig_beta_owner');
      }),
    );
  });
});

describe('database foundation', () => {
  const migrationUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq', 'loomtiq');
  const appUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq_app', 'loomtiq_app');

  beforeAll(async () => {
    await recreateDatabase(MAINTENANCE_URL, TEST_DATABASE);
  });

  it('applies migrations, keeps DDL off the app role, and rolls a failure back', async () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-migrate-'));
    const modules = fixtureModules(root);
    const first = await migrate({
      migrationUrl,
      appUrl,
      modules,
      check: false,
    });
    expect(first.applied.map((item) => `${item.schema} ${item.tag}`)).toEqual([
      'mig_alpha 0000_widget',
      'mig_beta 0000_note',
      'mig_alpha 0001_name_check',
    ]);

    const second = await migrate({ migrationUrl, appUrl, modules, check: false });
    expect(second.applied).toEqual([]);
    await expect(migrate({ migrationUrl, appUrl, modules, check: true })).resolves.toEqual({
      applied: [],
    });

    expect(await tableOwner(migrationUrl, 'mig_alpha', 'widget')).toBe('mig_alpha_owner');
    expect(await tableOwner(migrationUrl, 'mig_alpha', 'schema_migration')).toBe('mig_alpha_owner');
    expect(await tableOwner(migrationUrl, 'mig_beta', 'note')).toBe('mig_beta_owner');

    await insertWidget(appUrl, uuidv7(), 'panel');
    expect(await tryStatement(appUrl, 'create-table')).toBe('42501');
    expect(await tryStatement(appUrl, 'create-schema')).toBe('42501');
    expect(await tryStatement(appUrl, 'insert-journal')).toBe('42501');
    expect(await showTimeout(appUrl, 'statement_timeout')).toBe('15s');
    expect(await showTimeout(appUrl, 'lock_timeout')).toBe('3s');
    expect(await showTimeout(appUrl, 'idle_in_transaction_session_timeout')).toBe('30s');

    writeJournal(
      join(root, 'mig-alpha', 'infra', 'migrations'),
      [
        { idx: 0, when: 1_000, tag: '0000_widget' },
        { idx: 1, when: 3_000, tag: '0001_name_check' },
      ],
      {
        '0000_widget': `create table "mig_alpha"."widget" (\n  "id" uuid primary key not null,\n  "name" text not null\n);\n-- edited\n`,
        '0001_name_check': `alter table "mig_alpha"."widget" add constraint "widget_name_not_blank" check (length(btrim("name")) > 0);\n`,
      },
    );
    await expect(migrate({ migrationUrl, appUrl, modules, check: false })).rejects.toThrow(
      /changed after it was applied/,
    );
    expect(await tableExists(migrationUrl, 'mig_alpha', 'widget')).toBe(true);
    fixtureModules(root);

    const gammaFolder = join(root, 'mig-gamma', 'infra', 'migrations');
    writeJournal(gammaFolder, [{ idx: 0, when: 4_000, tag: '0000_bad' }], {
      '0000_bad': `create table "mig_gamma"."rolled_back" ("id" integer not null);\n--> statement-breakpoint\nselect 1 / 0;\n`,
    });
    const withGamma = [
      ...modules,
      { moduleName: 'mig-gamma', schema: 'mig_gamma', migrationsFolder: gammaFolder },
    ];
    await expect(
      migrate({ migrationUrl, appUrl, modules: withGamma, check: true }),
    ).rejects.toThrow(/Pending migrations/);
    expect(await tableExists(migrationUrl, 'mig_gamma', 'rolled_back')).toBe(false);

    await expect(
      migrate({ migrationUrl, appUrl, modules: withGamma, check: false }),
    ).rejects.toThrow(/rolled back/);
    expect(await tableExists(migrationUrl, 'mig_gamma', 'rolled_back')).toBe(false);
    expect(await migrationTags(migrationUrl, 'mig_gamma')).toEqual([]);
    expect(await migrationTags(migrationUrl, 'mig_alpha')).toEqual([
      '0000_widget',
      '0001_name_check',
    ]);

    writeJournal(gammaFolder, [{ idx: 0, when: 4_000, tag: '0000_bad' }], {
      '0000_bad': `create table "mig_gamma"."kept" ("id" integer not null);\n`,
    });
    const repaired = await migrate({ migrationUrl, appUrl, modules: withGamma, check: false });
    expect(repaired.applied.map((item) => item.tag)).toEqual(['0000_bad']);
    expect(await tableExists(migrationUrl, 'mig_gamma', 'kept')).toBe(true);
    expect(await tableOwner(migrationUrl, 'mig_gamma', 'kept')).toBe('mig_gamma_owner');
  });

  it('runs the compiled runner against the workspace and clears tenant settings', async () => {
    await recreateDatabase(MAINTENANCE_URL, TEST_DATABASE);
    const workspace = findWorkspaceRoot();
    const cli = join(workspace, 'platform/db/dist/migrate-cli.js');
    const env = {
      ...process.env,
      MIGRATION_DATABASE_URL: migrationUrl,
      DATABASE_URL: appUrl,
    };
    const applied = await execFileAsync(process.execPath, [cli], { cwd: workspace, env });
    const appliedCount = applied.stdout.match(/Applied (\d+) migration\(s\)\./);
    expect(appliedCount).not.toBeNull();
    expect(Number(appliedCount?.[1])).toBeGreaterThanOrEqual(5);
    expect(applied.stdout).toContain('master_data 0000_schema_comment');
    expect(applied.stdout).toContain('audit 0000_audit_entry');
    expect(applied.stdout).toContain('audit 0001_append_only_rls');
    expect(applied.stdout).toContain('access 0000_access_grants');
    expect(applied.stdout).toContain('reference 0000_note');
    expect(applied.stdout).toContain('reference 0001_drop_note');

    const again = await execFileAsync(process.execPath, [cli], { cwd: workspace, env });
    expect(again.stdout).toContain('Applied 0 migration(s).');

    const check = await execFileAsync(process.execPath, [cli, '--check'], { cwd: workspace, env });
    expect(check.stdout).toContain('Migrations are up to date.');

    const pool = createPool(appUrl, 1);
    try {
      const db = createDatabase(pool);
      const tenantId = uuidv7();
      const userId = uuidv7();
      const branchId = uuidv7();
      const companyId = uuidv7();
      const seen = await withTenantTransaction(
        db,
        { tenantId, branchIds: [branchId], companyIds: [companyId], userId },
        async (tx) => ({
          tenantId: await readSessionSetting(tx, 'app.tenant_id'),
          branchIds: await readSessionSetting(tx, 'app.branch_ids'),
          companyIds: await readSessionSetting(tx, 'app.company_ids'),
          userId: await readSessionSetting(tx, 'app.user_id'),
        }),
      );
      expect(seen).toEqual({ tenantId, branchIds: branchId, companyIds: companyId, userId });
      // Custom GUCs fall back to '' after SET LOCAL, which matches no tenant.
      expect(await readSessionSetting(db, 'app.tenant_id')).toBe('');
      expect(await readSessionSetting(db, 'app.branch_ids')).toBe('');
      expect(await readSessionSetting(db, 'app.company_ids')).toBe('');
      expect(await readSessionSetting(db, 'app.user_id')).toBe('');
    } finally {
      await pool.end();
    }

    const probePool = createProbePool(appUrl);
    try {
      await expect(pingPool(probePool)).resolves.toBe(true);
    } finally {
      await probePool.end();
    }

    const badRoot = mkdtempSync(join(tmpdir(), 'loomtiq-cli-fail-'));
    const badInfra = join(badRoot, 'mig-fail', 'infra');
    mkdirSync(join(badInfra, 'migrations', 'meta'), { recursive: true });
    writeFileSync(
      join(badInfra, 'migration.json'),
      JSON.stringify({ module: 'mig-fail', schema: 'mig_fail' }),
    );
    writeJournal(join(badInfra, 'migrations'), [{ idx: 0, when: 1, tag: '0000_boom' }], {
      '0000_boom': 'select 1 / 0;\n',
    });
    const failed = await runCli(cli, ['--root', badRoot], workspace, env);
    expect(failed.code).toBe(1);
    expect(failed.stderr).toMatch(/rolled back/);
    expect(await tableExists(migrationUrl, 'mig_fail', 'schema_migration')).toBe(true);
  });
});

describe('probe pool', () => {
  it('PERF-F07 TC1 three pings share one connection', async () => {
    const pool = createProbePool(MAINTENANCE_URL);
    let connections = 0;
    pool.on('connect', () => {
      connections += 1;
    });
    try {
      await expect(pingPool(pool)).resolves.toBe(true);
      await expect(pingPool(pool)).resolves.toBe(true);
      await expect(pingPool(pool)).resolves.toBe(true);
      expect(connections).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('PERF-F07 TC2 answers false after the timeout when its only connection is held', async () => {
    const pool = createProbePool(MAINTENANCE_URL);
    const heldConnection = await pool.connect();
    try {
      await expect(pingPool(pool)).resolves.toBe(false);
    } finally {
      heldConnection.release();
      await pool.end();
    }
  }, 10_000);

  it('PERF-F07 TC4 answers false once the pool has ended', async () => {
    const pool = createProbePool(MAINTENANCE_URL);
    await pool.end();
    await expect(pingPool(pool)).resolves.toBe(false);
  });
});

async function runCli(
  cli: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const result = await execFileAsync(process.execPath, [cli, ...args], { cwd, env });
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof failed.code === 'number' ? failed.code : 1,
      stdout: failed.stdout ?? '',
      stderr: failed.stderr ?? '',
    };
  }
}
