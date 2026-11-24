import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

describe('branch time zone migration', () => {
  const folder = join(process.cwd(), 'infra/migrations');
  const sql = readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n');

  it('adds an IANA check and does not guess a zone for existing branches', () => {
    expect(sql).toContain('org.is_iana_time_zone');
    expect(sql).toContain('branch_time_zone_iana_chk');
    expect(sql.toLowerCase()).toContain('pg_timezone_names');
    expect(sql).toContain('Etc|posix|right');
    expect(sql.toLowerCase()).not.toMatch(/update\s+"?org"?\."?branch"?/);
    expect(sql.toLowerCase()).not.toContain("default 'asia/");
    expect(sql.toLowerCase()).not.toContain("default 'utc");
  });
});
