import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { branchScopeColumns, companyScopeColumns } from '@loomtiq/tenancy';
import { mdmTableClassification } from '../domain/classification';
import { postgresSchema } from '../domain/name';
import {
  branch,
  branchSetting,
  org,
  organisation,
  company,
  companySetting,
  costCentre,
  costCentreMapping,
  unit,
  unitLink,
} from '../infra/schema';

const tables = {
  organisation,
  company,
  branch,
  company_setting: companySetting,
  branch_setting: branchSetting,
  unit,
  unit_link: unitLink,
  cost_centre: costCentre,
  cost_centre_mapping: costCentreMapping,
} as const;

describe('org schema', () => {
  it('keeps the branch company only on org.branch and matches the ownership class', () => {
    expect(org.schemaName).toBe(postgresSchema);
    const branchColumns = getTableConfig(branch).columns;
    expect(branchColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(['time_zone', 'address', 'latitude', 'longitude']),
    );
    const membership = branchColumns.filter((column) => column.name === 'company_id');
    expect(membership).toHaveLength(1);
    expect(membership[0]?.notNull).toBe(true);
    const indexNames = getTableConfig(branch).indexes.map((entry) => entry.config.name);
    expect(indexNames).toContain('branch_tenant_code_lower_uidx');
    expect(indexNames).not.toContain('branch_tenant_code_uidx');
    expect(branchScopeColumns().branchId).toBeDefined();
    expect(companyScopeColumns().companyId).toBeDefined();
    const branchColumn = 'branch_id';
    const companyColumn = 'company_id';

    for (const entry of mdmTableClassification) {
      if (entry.status !== 'present') {
        continue;
      }
      const table = tables[entry.table];
      const names = getTableConfig(table).columns.map((column) => column.name);
      expect(getTableConfig(table).schema).toBe('org');
      expect(getTableName(table)).toBe(entry.table);
      expect(names).toContain('tenant_id');
      if (entry.ownership === 'branch') {
        expect(names).toContain(branchColumn);
        expect(names).not.toContain(companyColumn);
      }
      if (entry.ownership === 'company') {
        expect(names).toContain(companyColumn);
        expect(names).not.toContain(branchColumn);
      }
      if (entry.ownership === 'tenant') {
        expect(names).not.toContain(branchColumn);
        if (entry.companyMembership) {
          expect(names).toContain(companyColumn);
        } else {
          expect(names).not.toContain(companyColumn);
        }
      }
    }
  });
});
