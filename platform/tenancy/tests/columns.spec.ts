import { getTableConfig } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns, companyScopeColumns } from '../src';

describe('scope columns', () => {
  it('adds branch_id on a branch-owned table and not a company column', () => {
    const inventory = moduleSchema('inventory');
    const lot = inventory.table('lot', {
      id: uuidV7PrimaryKey(),
      ...standardColumns(),
      ...branchScopeColumns(),
    });
    const names = getTableConfig(lot).columns.map((column) => column.name);
    expect(names).toContain('tenant_id');
    expect(names).toContain('branch_id');
    expect(names).not.toContain('company_id');
    expect(getTableConfig(lot).columns.find((column) => column.name === 'branch_id')?.notNull).toBe(
      true,
    );
  });

  it('adds company_id on a company-owned table and not branch_id', () => {
    const warehouse = moduleSchema('warehouse');
    const site = warehouse.table('site', {
      id: uuidV7PrimaryKey(),
      ...standardColumns(),
      ...companyScopeColumns(),
    });
    const names = getTableConfig(site).columns.map((column) => column.name);
    expect(names).toContain('company_id');
    expect(names).not.toContain('branch_id');
  });
});
