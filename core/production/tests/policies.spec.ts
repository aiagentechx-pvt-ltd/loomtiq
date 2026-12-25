import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTableColumns } from 'drizzle-orm';
import { standardColumns } from '@loomtiq/db';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import { productionOrder, productionOrderLine } from '../infra/order-schema';
import { recipe, recipeLine, recipeOutput, recipeVersion } from '../infra/schema';

const infra = join(process.cwd(), 'infra');
const tenantTables = {
  recipe,
  recipe_version: recipeVersion,
  recipe_line: recipeLine,
  recipe_output: recipeOutput,
};
const branchTables = {
  production_order: productionOrder,
  production_order_line: productionOrderLine,
};
const tables = { ...tenantTables, ...branchTables };

const sourcesIn = (folder: string, suffix: string) =>
  readdirSync(folder)
    .filter((name) => name.endsWith(suffix))
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n');

describe('production tables', () => {
  it.each(Object.keys(tenantTables))(
    '#1489 TC1 forces the tenant policy of platform/tenancy on %s',
    (table) => {
      expect(sourcesIn(join(infra, 'migrations'), '.sql')).toContain(
        rowLevelSecuritySql({ schema: 'production', table, ownership: 'tenant' }),
      );
    },
  );

  it.each(Object.keys(branchTables))(
    '#1490 TC1 forces the branch policy of platform/tenancy on %s',
    (table) => {
      expect(sourcesIn(join(infra, 'migrations'), '.sql')).toContain(
        rowLevelSecuritySql({ schema: 'production', table, ownership: 'branch' }),
      );
    },
  );

  it.each(Object.entries(tables))(
    '#1489 TC1 and #1490 TC1 give %s the standard columns',
    (_name, table) => {
      expect(Object.keys(getTableColumns(table))).toEqual(
        expect.arrayContaining(Object.keys(standardColumns())),
      );
    },
  );

  it('#1489 TC1 lists every table the schema declares', () => {
    const declared = sourcesIn(infra, 'schema.ts').matchAll(/production\.table\(\s*'([a-z_]+)'/g);
    expect([...declared].map((match) => match[1]).sort()).toEqual(Object.keys(tables).sort());
  });
});
