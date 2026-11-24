import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('branch site migration', () => {
  const original = readFileSync(join(process.cwd(), 'infra/migrations/0000_org_scope.sql'), 'utf8');
  const site = readFileSync(join(process.cwd(), 'infra/migrations/0004_branch_site.sql'), 'utf8');

  it('keeps company_id NOT NULL and makes the code unique ignoring case', () => {
    expect(original).toContain('"company_id" uuid NOT NULL');
    expect(site.toLowerCase()).not.toContain('drop not null');
    expect(site).toContain('branch_tenant_code_lower_uidx');
    expect(site).toContain('lower("code")');
    expect(site).not.toContain('lower("name")');
    expect(site).toContain('branch_coordinates_chk');
    expect(site).toContain('"address" text;');
    expect(site).not.toContain("DEFAULT ''");
    expect(site.toLowerCase()).not.toContain('address" text not null');
  });
});
