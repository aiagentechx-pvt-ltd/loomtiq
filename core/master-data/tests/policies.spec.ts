import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');

function migrationSql(): string {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n');
}

function tenantPolicy(table: string): string {
  return rowLevelSecuritySql({ schema: 'master_data', table, ownership: 'tenant' });
}

describe('master-data row level security', () => {
  it('MD-T01 TC11 embeds the tenant policy from platform/tenancy', () => {
    for (const table of ['item', 'item_variant']) {
      expect(migrationSql()).toContain(tenantPolicy(table));
    }
  });

  it('MD-T03 TC7 embeds the tenant policy for party', () => {
    expect(migrationSql()).toContain(tenantPolicy('party'));
  });

  it('#1455 TC1 embeds the tenant policy for attribute_value', () => {
    expect(migrationSql()).toContain(tenantPolicy('attribute_value'));
  });
});
