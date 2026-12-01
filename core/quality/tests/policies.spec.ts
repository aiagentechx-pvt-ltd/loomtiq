import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const migrationSql = readdirSync(folder)
  .filter((name) => name.endsWith('.sql'))
  .map((name) => readFileSync(join(folder, name), 'utf8'))
  .join('\n');

describe('quality row level security', () => {
  it.each(['inspection_request', 'disposition'])(
    'QA-T02 TC7 embeds the branch policy for %s',
    (table) => {
      expect(migrationSql).toContain(
        rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' }),
      );
    },
  );
});
