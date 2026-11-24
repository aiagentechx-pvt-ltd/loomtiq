import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from '../../src/migrate';
import type { ModuleRegistration } from '../../src/discover';
import { recreateDatabase } from '../probes.sql-escape';
import { tablePrivileges, tryAppStatement } from '../append-only.sql-escape';

const MAINTENANCE_URL =
  process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const TEST_DATABASE = 'loomtiq_append_only_test';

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

function appendOnlyModule(root: string): ModuleRegistration {
  const folder = join(root, 'mig-log', 'infra', 'migrations');
  mkdirSync(join(folder, 'meta'), { recursive: true });
  writeFileSync(
    join(root, 'mig-log', 'infra', 'migration.json'),
    JSON.stringify({ module: 'mig-log', schema: 'mig_log', appendOnlyTables: ['event'] }),
  );
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: [{ idx: 0, version: '7', when: 1, tag: '0000_event', breakpoints: true }],
    }),
  );
  writeFileSync(
    join(folder, '0000_event.sql'),
    [
      'create table "mig_log"."event" ("id" uuid primary key not null);',
      '--> statement-breakpoint',
      'create table "mig_log"."note" ("id" uuid primary key not null);',
      '',
    ].join('\n'),
  );
  return {
    moduleName: 'mig-log',
    schema: 'mig_log',
    migrationsFolder: folder,
    appendOnlyTables: ['event'],
  };
}

describe('append-only grants', () => {
  const migrationUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq', 'loomtiq');
  const appUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq_app', 'loomtiq_app');

  beforeAll(async () => {
    await recreateDatabase(MAINTENANCE_URL, TEST_DATABASE);
  });

  it('revokes update, delete, and truncate after every grant, including a second migrate', async () => {
    const modules = [appendOnlyModule(mkdtempSync(join(tmpdir(), 'loomtiq-append-')))];
    await migrate({ migrationUrl, appUrl, modules, check: false });
    expect(await tablePrivileges(migrationUrl, 'mig_log', 'event')).toEqual(['INSERT', 'SELECT']);
    expect(await tablePrivileges(migrationUrl, 'mig_log', 'note')).toEqual([
      'DELETE',
      'INSERT',
      'SELECT',
      'UPDATE',
    ]);
    expect(await tryAppStatement(appUrl, 'update')).toBe('42501');
    expect(await tryAppStatement(appUrl, 'delete')).toBe('42501');
    expect(await tryAppStatement(appUrl, 'truncate')).toBe('42501');

    const again = await migrate({ migrationUrl, appUrl, modules, check: false });
    expect(again.applied).toEqual([]);
    expect(await tablePrivileges(migrationUrl, 'mig_log', 'event')).toEqual(['INSERT', 'SELECT']);
    expect(await tablePrivileges(migrationUrl, 'mig_log', 'note')).toEqual([
      'DELETE',
      'INSERT',
      'SELECT',
      'UPDATE',
    ]);
  });
});

function writeAppendOnlyModule(options: {
  root: string;
  moduleName: string;
  schema: string;
  appendOnlyTables: readonly string[];
  migrations: readonly { tag: string; when: number; sql: string }[];
}): ModuleRegistration {
  const folder = join(options.root, options.moduleName, 'infra', 'migrations');
  mkdirSync(join(folder, 'meta'), { recursive: true });
  writeFileSync(
    join(options.root, options.moduleName, 'infra', 'migration.json'),
    JSON.stringify({
      module: options.moduleName,
      schema: options.schema,
      appendOnlyTables: options.appendOnlyTables,
    }),
  );
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: options.migrations.map((migration, idx) => ({
        idx,
        version: '7',
        when: migration.when,
        tag: migration.tag,
        breakpoints: true,
      })),
    }),
  );
  for (const migration of options.migrations) {
    writeFileSync(join(folder, `${migration.tag}.sql`), migration.sql);
  }
  return {
    moduleName: options.moduleName,
    schema: options.schema,
    migrationsFolder: folder,
    appendOnlyTables: options.appendOnlyTables,
  };
}

describe('append-only table names', () => {
  const migrationUrl = databaseUrl(
    MAINTENANCE_URL,
    'loomtiq_append_only_typo_test',
    'loomtiq',
    'loomtiq',
  );
  const appUrl = databaseUrl(
    MAINTENANCE_URL,
    'loomtiq_append_only_typo_test',
    'loomtiq_app',
    'loomtiq_app',
  );

  beforeAll(async () => {
    await recreateDatabase(MAINTENANCE_URL, 'loomtiq_append_only_typo_test');
  });

  it('fails after the last grant when appendOnlyTables names a table that was never created', async () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-append-typo-'));
    const migrationJson = join(root, 'mig-typo', 'infra', 'migration.json');
    const modules = [
      writeAppendOnlyModule({
        root,
        moduleName: 'mig-typo',
        schema: 'mig_typo',
        appendOnlyTables: ['evnet'],
        migrations: [
          {
            tag: '0000_event',
            when: 1,
            sql: 'create table "mig_typo"."event" ("id" uuid primary key not null);\n',
          },
        ],
      }),
    ];
    await expect(migrate({ migrationUrl, appUrl, modules, check: false })).rejects.toThrow(
      `Append-only table mig_typo.evnet listed in ${migrationJson} does not exist.`,
    );
  });

  it('waits for the last migration of the module before requiring the table', async () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-append-late-'));
    const modules = [
      writeAppendOnlyModule({
        root,
        moduleName: 'mig-late',
        schema: 'mig_late',
        appendOnlyTables: ['event'],
        migrations: [
          {
            tag: '0000_note',
            when: 1,
            sql: 'create table "mig_late"."note" ("id" uuid primary key not null);\n',
          },
          {
            tag: '0001_event',
            when: 2,
            sql: 'create table "mig_late"."event" ("id" uuid primary key not null);\n',
          },
        ],
      }),
    ];
    const applied = await migrate({ migrationUrl, appUrl, modules, check: false });
    expect(applied.applied.map((item) => item.tag)).toEqual(['0000_note', '0001_event']);
    expect(await tablePrivileges(migrationUrl, 'mig_late', 'event')).toEqual(['INSERT', 'SELECT']);
  });

  it('fails a later migrate when the listed name no longer matches a table', async () => {
    const root = mkdtempSync(join(tmpdir(), 'loomtiq-append-renamed-'));
    const migrationJson = join(root, 'mig-keep', 'infra', 'migration.json');
    const created = writeAppendOnlyModule({
      root,
      moduleName: 'mig-keep',
      schema: 'mig_keep',
      appendOnlyTables: ['event'],
      migrations: [
        {
          tag: '0000_event',
          when: 1,
          sql: 'create table "mig_keep"."event" ("id" uuid primary key not null);\n',
        },
      ],
    });
    await migrate({ migrationUrl, appUrl, modules: [created], check: false });
    const typo = { ...created, appendOnlyTables: ['evnet'] as const };
    const expected = `Append-only table mig_keep.evnet listed in ${migrationJson} does not exist.`;
    await expect(migrate({ migrationUrl, appUrl, modules: [typo], check: true })).rejects.toThrow(
      expected,
    );
    await expect(migrate({ migrationUrl, appUrl, modules: [typo], check: false })).rejects.toThrow(
      expected,
    );
  });
});
