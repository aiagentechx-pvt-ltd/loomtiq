import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { pgSchema, text } from 'drizzle-orm/pg-core';
import { asPlanner } from './order-fixture';

const BLOCK_COMMENT = /\/\*[^]*?\*\//g;
const SUITE_CALL =
  /^define(?:AppendOnly)?TenantIsolation\(\{\s*name: '[^']+',\s*schema: 'production',\s*table: '([a-z_]+)'/gm;

/** What the database itself says it has, so a table made by a migration alone is found too. */
const databaseTables = pgSchema('information_schema').table('tables', {
  schema: text('table_schema').notNull(),
  name: text('table_name').notNull(),
});

/** The tables a spec gives to the two-tenant suite. The call must start its line: one inside a `skip` or a comment does not count. */
const tablesInSuite = (specSource: string) =>
  [...specSource.replaceAll(BLOCK_COMMENT, '').matchAll(SUITE_CALL)].flatMap(
    ([, table]) => table ?? [],
  );

const folder = join(process.cwd(), 'tests/integration');
const specSources = readdirSync(folder)
  .filter((name) => name.endsWith('.integration.spec.ts'))
  .map((name) => readFileSync(join(folder, name), 'utf8'));
const covered = specSources.flatMap(tablesInSuite);

const readProductionTables = () =>
  asPlanner(async (tx) => {
    const rows = await tx
      .select({ name: databaseTables.name })
      .from(databaseTables)
      .where(eq(databaseTables.schema, 'production'));
    return rows.map(({ name }) => name);
  });

const withoutSuite = (tables: readonly string[]) =>
  tables.filter((table) => !covered.includes(table));

describe('the two-tenant isolation suite of production', () => {
  // TC2 is the suite itself: every call found here runs in its own spec, against the same database.
  it('#1537 TC1 and TC2 runs for every table of the database', async () => {
    const tables = await readProductionTables();
    expect(tables).toContain('production_order');
    expect(withoutSuite(tables)).toEqual([]);
  });

  it('#1537 TC3 names a table that no spec gives to the suite', async () => {
    const tables = await readProductionTables();
    expect(withoutSuite([...tables, 'production_order_added'])).toEqual(['production_order_added']);
  });

  it('#1537 TC3 does not count a call that is commented out or skipped', () => {
    const call =
      "defineTenantIsolation({\n  name: 'n',\n  schema: 'production',\n  table: 'recipe',";
    expect(tablesInSuite(call)).toEqual(['recipe']);
    expect(tablesInSuite(`// ${call}`)).toEqual([]);
    expect(tablesInSuite(`/*\n${call}\n*/`)).toEqual([]);
    expect(tablesInSuite(`describe.skip('off', () => {\n  ${call}`)).toEqual([]);
  });
});
