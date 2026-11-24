import { mdmTableClassification } from '../domain/classification';

describe('MDM table classification', () => {
  it('names the present org tables and the planned classes', () => {
    const present = mdmTableClassification.filter((row) => row.status === 'present');
    expect(present.map((row) => `${row.schema}.${row.table}:${row.ownership}`)).toEqual([
      'org.organisation:tenant',
      'org.company:tenant',
      'org.branch:tenant',
      'org.company_setting:company',
      'org.branch_setting:branch',
      'org.unit:tenant',
      'org.unit_link:tenant',
      'org.cost_centre:tenant',
      'org.cost_centre_mapping:tenant',
    ]);
    expect(present.filter((row) => row.companyMembership).map((row) => row.table)).toEqual([
      'branch',
    ]);

    const planned = mdmTableClassification.filter((row) => row.status === 'planned');
    const byName = new Map(planned.map((row) => [row.name, row.ownership]));
    expect(byName.get('warehouse')).toBe('company');
    expect(byName.get('storage zone')).toBe('company');
    expect(byName.get('rack')).toBe('company');
    expect(byName.get('bin')).toBe('company');
    expect(byName.get('floor')).toBe('branch');
    expect(byName.get('store')).toBe('branch');
    for (const name of [
      'uom',
      'material',
      'grade',
      'reason',
      'activity',
      'customer',
      'dealer',
      'supplier',
      'item',
    ]) {
      expect(byName.get(name)).toBe('tenant');
    }
  });
});
