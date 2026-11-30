import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');

describe('inventory row level security', () => {
  it('INV-T11 TC14 embeds the tenant policy from platform/tenancy', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'inventory', table, ownership: 'tenant' }),
      );
    }
  });
});
