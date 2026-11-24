import {
  buildMatrix,
  diffGrants,
  knownKeys,
  screenIsVisible,
  withKey,
  type PermissionChoice,
} from '@loomtiq/access/ui';

function choice(
  module: string,
  menu: string,
  action: string,
  group: PermissionChoice['group'],
  labels: { module?: string; menu?: string } = {},
): PermissionChoice {
  return {
    key: `${module}.${menu}.${action}`,
    label: `${action} ${menu}`,
    module,
    menu,
    action,
    group,
    moduleLabel: labels.module ?? module,
    menuLabel: labels.menu ?? menu,
  };
}

const catalogue: PermissionChoice[] = [
  choice('workforce', 'employee', 'view', 'master', { module: 'People', menu: 'Employee' }),
  choice('workforce', 'employee', 'save', 'master', { module: 'People', menu: 'Employee' }),
  choice('workforce', 'employee', 'edit', 'master', { module: 'People', menu: 'Employee' }),
  choice('workforce', 'separation', 'view', 'transaction', { module: 'People', menu: 'Separation' }),
  choice('workforce', 'separation', 'approve', 'transaction', { module: 'People', menu: 'Separation' }),
  choice('workforce', 'headcount', 'view', 'report', { module: 'People', menu: 'Headcount' }),
  choice('workforce', 'headcount', 'export', 'report', { module: 'People', menu: 'Headcount' }),
  choice('access', 'roles', 'view', 'setup', { module: 'Administration', menu: 'Roles' }),
];

describe('buildMatrix', () => {
  const matrix = buildMatrix(catalogue);

  it('lists only the registered modules', () => {
    expect(matrix.map((module) => module.module)).toEqual(['access', 'workforce']);
    expect(matrix.map((module) => module.label)).toEqual(['Administration', 'People']);
  });

  it('orders groups Master, Transaction, Reports, Setup and drops empty ones', () => {
    const workforce = matrix.find((module) => module.module === 'workforce');
    expect(workforce?.groups.map((entry) => entry.group)).toEqual(['master', 'transaction', 'report']);
    const access = matrix.find((module) => module.module === 'access');
    expect(access?.groups.map((entry) => entry.group)).toEqual(['setup']);
  });

  it('marks the actions a report cannot carry as not applying', () => {
    const report = matrix
      .find((module) => module.module === 'workforce')
      ?.groups.find((entry) => entry.group === 'report')?.screens[0];
    expect(report?.cells.save).toEqual({ kind: 'not-apply' });
    expect(report?.cells.edit).toEqual({ kind: 'not-apply' });
    expect(report?.cells.cancel).toEqual({ kind: 'not-apply' });
    expect(report?.cells.approve).toEqual({ kind: 'not-apply' });
    expect(report?.cells.view).toEqual({ kind: 'key', key: 'workforce.headcount.view' });
    expect(report?.cells.print).toEqual({ kind: 'not-offered' });
    expect(report?.cells.export).toEqual({ kind: 'key', key: 'workforce.headcount.export' });
  });

  it('marks an action with no key on a master as not offered, not as not applying', () => {
    const employee = matrix
      .find((module) => module.module === 'workforce')
      ?.groups.find((entry) => entry.group === 'master')?.screens[0];
    expect(employee?.cells.cancel).toEqual({ kind: 'not-offered' });
    expect(employee?.cells.save).toEqual({ kind: 'key', key: 'workforce.employee.save' });
  });

  it('ignores an action the matrix has no column for', () => {
    const odd = buildMatrix([choice('workforce', 'employee', 'manage', 'master')]);
    expect(odd).toEqual([]);
  });
});

describe('diffGrants', () => {
  it('has no changes when the keys match, whatever their order', () => {
    const diff = diffGrants(
      catalogue,
      ['workforce.employee.view', 'workforce.employee.save'],
      ['workforce.employee.save', 'workforce.employee.view'],
    );
    expect(diff.count).toBe(0);
    expect(diff.screens).toEqual([]);
  });

  it('lists what each screen adds and removes', () => {
    const diff = diffGrants(
      catalogue,
      ['workforce.employee.view', 'workforce.headcount.view', 'workforce.headcount.export'],
      ['workforce.employee.view', 'workforce.employee.edit', 'workforce.separation.approve', 'workforce.headcount.view'],
    );
    expect(diff.count).toBe(3);
    expect(diff.screens).toEqual([
      { module: 'workforce', menu: 'employee', label: 'Employee', added: ['edit'], removed: [] },
      { module: 'workforce', menu: 'separation', label: 'Separation', added: ['approve'], removed: [] },
      { module: 'workforce', menu: 'headcount', label: 'Headcount', added: [], removed: ['export'] },
    ]);
    expect([...diff.keys].sort()).toEqual([
      'workforce.employee.edit',
      'workforce.headcount.export',
      'workforce.separation.approve',
    ]);
  });

  it('reports adds and removes on one screen together', () => {
    const diff = diffGrants(catalogue, ['workforce.employee.save'], ['workforce.employee.edit']);
    expect(diff.count).toBe(2);
    expect(diff.screens).toEqual([
      { module: 'workforce', menu: 'employee', label: 'Employee', added: ['edit'], removed: ['save'] },
    ]);
  });

  it('ignores keys the catalogue no longer offers', () => {
    const diff = diffGrants(catalogue, ['workforce.employee.manage'], []);
    expect(diff.count).toBe(0);
  });

  it('counts a ticked box that is then cleared as no change', () => {
    const saved = ['workforce.employee.view'];
    const ticked = withKey(saved, 'workforce.employee.edit', true);
    expect(diffGrants(catalogue, saved, ticked).count).toBe(1);
    expect(diffGrants(catalogue, saved, withKey(ticked, 'workforce.employee.edit', false)).count).toBe(0);
  });
});

describe('keys', () => {
  it('adds and removes a key in sorted order without repeating it', () => {
    expect(withKey(['b', 'a'], 'c', true)).toEqual(['a', 'b', 'c']);
    expect(withKey(['a', 'b'], 'a', true)).toEqual(['a', 'b']);
    expect(withKey(['a', 'b'], 'a', false)).toEqual(['b']);
  });

  it('keeps only the keys the catalogue offers', () => {
    expect(
      knownKeys(catalogue, ['workforce.employee.view', 'workforce.employee.manage', 'workforce.employee.view']),
    ).toEqual(['workforce.employee.view']);
  });

  it('hides a screen with no box ticked and shows it with any one', () => {
    const employee = buildMatrix(catalogue)
      .find((module) => module.module === 'workforce')
      ?.groups.find((entry) => entry.group === 'master')?.screens[0];
    if (!employee) {
      throw new Error('Missing screen.');
    }
    expect(screenIsVisible(employee, new Set())).toBe(false);
    expect(screenIsVisible(employee, new Set(['workforce.employee.save']))).toBe(true);
    expect(screenIsVisible(employee, new Set(['workforce.separation.view']))).toBe(false);
  });
});
