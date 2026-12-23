import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverModules, type ModuleRegistration } from '../../src/discover';
import { findWorkspaceRoot } from '../../src/env';
import { migrate } from '../../src/migrate';
import { recreateDatabase, tableExists } from '../probes.sql-escape';

const MAINTENANCE_URL =
  process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const TEST_DATABASE = 'loomtiq_db_retired_test';
const RETIRED_SCHEMA = 'finance_core';
const RETIRED_TABLES = ['account_group', 'ledger', 'party'];

function databaseUrl(username: string): string {
  const url = new URL(MAINTENANCE_URL);
  url.pathname = `/${TEST_DATABASE}`;
  url.username = username;
  url.password = username;
  return url.toString();
}

const migrationUrl = databaseUrl('loomtiq');
const urls = { migrationUrl, appUrl: databaseUrl('loomtiq_app') };
const currentModules = discoverModules(findWorkspaceRoot());

/** The removed module as it was registered, with one migration that creates `tables`. */
function retiredModule(tables: readonly string[]): ModuleRegistration {
  const migrationsFolder = mkdtempSync(join(tmpdir(), 'loomtiq-retired-'));
  mkdirSync(join(migrationsFolder, 'meta'));
  writeFileSync(
    join(migrationsFolder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: [{ idx: 0, version: '7', when: 1_000, tag: '0000_retired', breakpoints: true }],
    }),
  );
  writeFileSync(
    join(migrationsFolder, '0000_retired.sql'),
    tables
      .map((table) => `create table "${RETIRED_SCHEMA}"."${table}" ("id" uuid primary key);`)
      .join('\n--> statement-breakpoint\n'),
  );
  return { moduleName: 'retired', schema: RETIRED_SCHEMA, migrationsFolder };
}

/** Every module schema holds the runner's journal, so without it the schema is gone. */
function retiredSchemaExists(): Promise<boolean> {
  return tableExists(migrationUrl, RETIRED_SCHEMA, 'schema_migration');
}

describe('#1056 the retired finance schema', () => {
  beforeEach(async () => {
    await recreateDatabase(MAINTENANCE_URL, TEST_DATABASE);
  });

  it('#1056 TC2 is dropped from a database that has its tables', async () => {
    await migrate({ ...urls, modules: [retiredModule(RETIRED_TABLES)], check: false });
    expect(await retiredSchemaExists()).toBe(true);

    await migrate({ ...urls, modules: currentModules, check: false });

    expect(await retiredSchemaExists()).toBe(false);
    expect(await tableExists(migrationUrl, RETIRED_SCHEMA, 'ledger')).toBe(false);
    await expect(migrate({ ...urls, modules: currentModules, check: true })).resolves.toEqual({
      applied: [],
    });
  });

  it('#1056 TC2 is dropped from a database that was checked but never migrated', async () => {
    await expect(
      migrate({ ...urls, modules: [retiredModule(RETIRED_TABLES)], check: true }),
    ).rejects.toThrow(/Pending migrations/);
    expect(await retiredSchemaExists()).toBe(true);

    await migrate({ ...urls, modules: currentModules, check: false });

    expect(await retiredSchemaExists()).toBe(false);
  });

  it('#1056 TC2 is absent from a new database', async () => {
    await migrate({ ...urls, modules: currentModules, check: false });

    expect(await retiredSchemaExists()).toBe(false);
  });

  it('#1056 TC2 stops the migration when it holds a table nobody expected', async () => {
    const modules = [retiredModule([...RETIRED_TABLES, 'unexpected'])];
    await migrate({ ...urls, modules, check: false });

    await expect(migrate({ ...urls, modules: currentModules, check: false })).rejects.toThrow(
      /rolled back/,
    );

    expect(await tableExists(migrationUrl, RETIRED_SCHEMA, 'ledger')).toBe(true);
  });
});
