import { rowLevelSecuritySql } from '../src';

const predicate = (ownership: 'branch' | 'company' | 'tenant') =>
  rowLevelSecuritySql({ schema: 'inventory', table: 'lot', ownership });

describe('row level security SQL', () => {
  it('enables and forces row level security for a branch-owned table', () => {
    const sqlText = predicate('branch');
    const statements = sqlText.split('\n--> statement-breakpoint\n');
    expect(statements).toHaveLength(3);
    expect(sqlText).toContain('enable row level security');
    expect(sqlText).toContain('force row level security');
    expect(sqlText).toContain('tenant_isolation');
    expect(sqlText).toContain('app.tenant_id');
    expect(sqlText).toContain('branch_id = any');
    expect(sqlText).toContain('app.branch_ids');
    expect(sqlText).toContain('nullif(current_setting(');
    expect(sqlText).not.toContain('company_id');
    expect(sqlText).not.toContain('app.company_ids');
  });

  it('scopes a company-owned table by company_id and not by branch', () => {
    const sqlText = predicate('company');
    expect(sqlText).toContain('company_id = any');
    expect(sqlText).toContain('app.company_ids');
    expect(sqlText).toContain('app.tenant_id');
    expect(sqlText).not.toContain('branch_id');
    expect(sqlText).not.toContain('app.branch_ids');
  });

  it('scopes a tenant-owned table by tenant only', () => {
    const sqlText = predicate('tenant');
    expect(sqlText).toContain('app.tenant_id');
    expect(sqlText).not.toContain('branch_id');
    expect(sqlText).not.toContain('company_id');
    expect(sqlText).not.toContain('app.branch_ids');
    expect(sqlText).not.toContain('app.company_ids');
  });

  it.each([
    ['branch', 'branch_id', 'app.branch_ids'],
    ['company', 'company_id', 'app.company_ids'],
  ] as const)(
    '#531 TC1 a %s policy reads its id list in a subselect, and the tenant outside one',
    (ownership, column, setting) => {
      const sqlText = predicate(ownership);
      expect(sqlText).toContain(
        `${column} = any ((select coalesce(string_to_array(nullif(current_setting('${setting}'`,
      );
      expect(sqlText).toContain("tenant_id = nullif(current_setting('app.tenant_id'");
    },
  );

  it('rejects an identifier Postgres would not accept', () => {
    expect(() =>
      rowLevelSecuritySql({ schema: 'Inventory', table: 'lot', ownership: 'tenant' }),
    ).toThrow(/Postgres schema/);
    expect(() =>
      rowLevelSecuritySql({ schema: 'public', table: 'drop table', ownership: 'tenant' }),
    ).toThrow(/Postgres table/);
  });
});
