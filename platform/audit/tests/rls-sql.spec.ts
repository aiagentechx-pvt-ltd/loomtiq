import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const sql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../infra/migrations/0001_append_only_rls.sql'),
  'utf8',
);

describe('audit row level security', () => {
  it('embeds the tenancy helper for tenant-owned audit_entry', () => {
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'audit', table: 'audit_entry', ownership: 'tenant' }),
    );
  });
});
