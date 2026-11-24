import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const sql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../infra/migrations/0000_attachment.sql'),
  'utf8',
);

describe('files migration 0000', () => {
  it('embeds the tenancy helper for the tenant-owned attachment table', () => {
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'files', table: 'attachment', ownership: 'tenant' }),
    );
  });

  it('does not create its schema, which the runner owns', () => {
    expect(sql).not.toMatch(/create schema/i);
  });
});
