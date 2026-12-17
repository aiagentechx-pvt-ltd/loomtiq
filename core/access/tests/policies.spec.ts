import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const tables = [
  'app_user',
  'role',
  'role_permission',
  'scope_assignment',
  'browser_session',
  'password_issue',
  'branch_access_request',
  'user_preference',
  'push_device',
];

describe('access row level security', () => {
  it('embeds the tenant policy from platform/tenancy', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of tables) {
      expect(sql).toContain(rowLevelSecuritySql({ schema: 'access', table, ownership: 'tenant' }));
    }
  });
});
