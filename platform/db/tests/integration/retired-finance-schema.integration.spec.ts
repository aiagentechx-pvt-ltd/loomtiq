import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { pgSchema, text } from 'drizzle-orm/pg-core';
import { createDatabase, createPool } from '../../src';
import { discoverModules, type ModuleRegistration } from '../../src/discover';
import { findWorkspaceRoot } from '../../src/env';
import { migrate } from '../../src/migrate';
import { recreateDatabase, tableExists } from '../probes.sql-escape';
import { databaseUrl, writeJournal } from './migration-fixture';

const MAINTENANCE_URL =
  process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const TEST_DATABASE = 'loomtiq_db_retired_test';
const RETIRED_SCHEMA = 'finance_core';

const migrationUrl = databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq');
const urls = {
  migrationUrl,
  appUrl: databaseUrl(MAINTENANCE_URL, TEST_DATABASE, 'loomtiq_app'),
};
const currentModules = discoverModules(findWorkspaceRoot());

/** The three tables with the foreign keys they had, which decide whether one drop can take them. */
const RETIRED_TABLES = `create table "finance_core"."account_group" (
  "tenant_id" uuid, "id" uuid, "parent_id" uuid, primary key ("tenant_id", "id"),
  foreign key ("tenant_id", "parent_id") references "finance_core"."account_group" ("tenant_id", "id")
);
create table "finance_core"."ledger" (
  "tenant_id" uuid, "id" uuid, "group_id" uuid, primary key ("tenant_id", "id"),
  foreign key ("tenant_id", "group_id") references "finance_core"."account_group" ("tenant_id", "id")
);
create table "finance_core"."party" (
  "tenant_id" uuid, "id" uuid, "control_account_id" uuid, primary key ("tenant_id", "id"),
  foreign key ("tenant_id", "control_account_id") references "finance_core"."ledger" ("tenant_id", "id")
);
`;

/** The removed module as it was registered, with one migration that runs `sql`. */
function retiredModule(sql: string): ModuleRegistration {
  const migrationsFolder = mkdtempSync(join(tmpdir(), 'loomtiq-retired-'));
  const tag = '0000_retired';
  writeJournal(migrationsFolder, [{ idx: 0, when: 1_000, tag }], { [tag]: sql });
  return { moduleName: 'retired', schema: RETIRED_SCHEMA, migrationsFolder };
}

const schemata = pgSchema('information_schema').table('schemata', {
  schemaName: text('schema_name').notNull(),
});

async function retiredSchemaExists(): Promise<boolean> {
  const pool = createPool(migrationUrl, 1);
  try {
    const found = await createDatabase(pool)
      .select()
      .from(schemata)
      .where(eq(schemata.schemaName, RETIRED_SCHEMA));
    return found.length > 0;
  } finally {
    await pool.end();
  }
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
    const modules = [
      retiredModule(`${RETIRED_TABLES}create table "finance_core"."unexpected" ("id" uuid);`),
    ];
    await migrate({ ...urls, modules, check: false });

    await expect(migrate({ ...urls, modules: currentModules, check: false })).rejects.toThrow(
      /rolled back/,
    );

    expect(await tableExists(migrationUrl, RETIRED_SCHEMA, 'ledger')).toBe(true);
  });
});
