import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import { mdmTableClassification } from '../domain/classification';

const folder = join(process.cwd(), 'infra/migrations');

describe('org row level security', () => {
  it('embeds the policy helper for every present MDM table', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    const present = mdmTableClassification.filter((row) => row.status === 'present');
    expect(present.length).toBeGreaterThan(0);
    for (const table of present) {
      expect(sql).toContain(
        rowLevelSecuritySql({
          schema: table.schema,
          table: table.table,
          ownership: table.ownership,
        }),
      );
    }
  });
});
