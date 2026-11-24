import type { MenuResponse } from '../session/menu';
import { roleLabel, toScopeSwitcher } from './scope-view';

function menu(overrides: Partial<MenuResponse> = {}): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a', 'branch-b'],
    menus: [],
    accessExpiresAt: null,
    ...overrides,
  };
}

describe('scope switcher branch names', () => {
  it('shows branch names once the labels have loaded, and the id for a branch without one', () => {
    const view = toScopeSwitcher(
      menu({
        branchLabels: [
          { id: 'branch-a', code: 'MAR', name: 'Marina', companyName: 'Northwind Textiles' },
        ],
      }),
      false,
    );
    expect(view.branch).toBe('Marina');
    expect(view.branches).toEqual([
      { id: 'branch-a', label: 'Marina', code: 'MAR' },
      { id: 'branch-b', label: 'branch-b' },
    ]);
  });
});

describe('scope switcher branch list', () => {
  const listed = menu({
    branchOptions: [
      { id: 'branch-a', code: '1001', name: 'Riverside plant', isDefault: true, division: null },
      { id: 'branch-b', code: '1002', name: 'Hillside plant', isDefault: false, division: null },
    ],
  });

  it('lists the branches from GET /auth/branches by name and code', () => {
    const view = toScopeSwitcher(listed, false);
    expect(view.branch).toBe('Riverside plant');
    expect(view.branches).toEqual([
      { id: 'branch-a', label: 'Riverside plant', code: '1001' },
      { id: 'branch-b', label: 'Hillside plant', code: '1002' },
    ]);
  });

  it('shows a branch this tab was refused as unavailable', () => {
    expect(toScopeSwitcher(listed, false, ['branch-b']).branches).toEqual([
      { id: 'branch-a', label: 'Riverside plant', code: '1001' },
      { id: 'branch-b', label: 'Hillside plant', code: '1002', unavailable: true },
    ]);
  });

  it('keeps a refused branch the list no longer has, by the name the tab last knew', () => {
    const view = toScopeSwitcher(
      menu({
        branchOptions: [
          { id: 'branch-a', code: '1001', name: 'Riverside plant', isDefault: true, division: null },
        ],
        branchLabels: [
          { id: 'branch-b', code: '1002', name: 'Hillside plant', companyName: 'Demo Tenant' },
        ],
      }),
      false,
      ['branch-b'],
    );
    expect(view.branches).toEqual([
      { id: 'branch-a', label: 'Riverside plant', code: '1001' },
      { id: 'branch-b', label: 'Hillside plant', unavailable: true },
    ]);
  });
});

describe('scope switcher organisation name', () => {
  it('leaves the switcher unchanged when the organisation has no name yet', () => {
    expect(toScopeSwitcher(menu(), false)).toMatchObject({
      organisation: undefined,
      company: '',
      branch: 'branch-a',
    });
  });

  it('shows the organisation name in the compact switcher for corporate and branch', () => {
    const named = menu({ organisationName: 'Northwind' });
    expect(toScopeSwitcher(named, false).company).toBe('Northwind');
    expect(toScopeSwitcher({ ...named, assignment: { level: 'corporate' } }, false).company).toBe(
      'Northwind',
    );
  });

  it('keeps the company label and uses the organisation name on the wide layout', () => {
    const view = toScopeSwitcher(
      menu({
        organisationName: 'Northwind',
        assignment: { level: 'company', companyId: 'company-a' },
      }),
      true,
    );
    expect(view.organisation).toBe('Northwind');
    expect(view.company).toBe('Company');
  });
});

describe('role label', () => {
  it('names a regional (unit) user', () => {
    expect(roleLabel(menu({ assignment: { level: 'unit', unitId: 'unit-south' } }))).toBe(
      'shell.user.role.unit',
    );
  });
});
