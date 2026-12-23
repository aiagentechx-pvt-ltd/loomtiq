import { preferenceLimits } from '@loomtiq/contracts';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import {
  quickAccessAvailable,
  quickAccessLimit,
  quickAccessPlaced,
  routeForScreen,
} from './quick-access';

function menu(level: 'corporate' | 'branch', menus: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: level === 'corporate' ? null : 'branch-a',
    assignment: level === 'corporate' ? { level } : { level, branchId: 'branch-a' },
    branches: ['branch-a'],
    menus,
    accessExpiresAt: null,
  };
}

const organisation = { module: 'master-data', menu: 'organisation', actions: ['view'] };
const branches = { module: 'master-data', menu: 'branch', actions: ['view'] };
const employees = { module: 'workforce', menu: 'employee', actions: ['view'] };

describe('quickAccessAvailable', () => {
  it('offers the screens the user holds, in menu order, with their module icon', () => {
    expect(quickAccessAvailable(menu('corporate', [employees, branches]), webRoutes)).toEqual([
      { key: 'master-data.branch', labelKey: 'branch.title', iconKey: 'master-data' },
      { key: 'workforce.employee', labelKey: 'nav.workforce.employees', iconKey: 'workforce' },
    ]);
  });

  it('leaves out a corporate-only screen below corporate scope', () => {
    const keys = quickAccessAvailable(menu('branch', [organisation, branches]), webRoutes).map(
      (item) => item.key,
    );
    expect(keys).toEqual(['master-data.branch']);
  });

  it('#86 offers the inbound board, not the executive page that gathers it with other screens', () => {
    const arrivals = { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] };

    expect(quickAccessAvailable(menu('branch', [arrivals]), webRoutes)).toEqual([
      {
        key: 'purchasing.expected-receipt',
        labelKey: 'nav.purchasing.inbound',
        iconKey: 'purchasing',
      },
    ]);
    expect(routeForScreen('purchasing.expected-receipt', webRoutes)?.path).toBe(
      'purchasing/inbound',
    );
  });
});

describe('quickAccessPlaced', () => {
  const available = quickAccessAvailable(menu('corporate', [employees, branches]), webRoutes);

  it('shows nothing when no shortcut is saved', () => {
    expect(quickAccessPlaced(null, available)).toEqual([]);
  });

  it('keeps the saved order and hides a screen the user lost', () => {
    const placed = quickAccessPlaced(['workforce.employee', 'access.users', 'master-data.branch'], available);
    expect(placed.map((item) => item.key)).toEqual(['workforce.employee', 'master-data.branch']);
  });
});

describe('quick access', () => {
  it('opens the route a screen key names', () => {
    expect(routeForScreen('workforce.employee', webRoutes)?.path).toBe('workforce/employees/*');
    expect(routeForScreen('nothing.here', webRoutes)).toBeUndefined();
  });

  it('#86 opens the Users page from its key, not the Administration overview that gathers it', () => {
    expect(routeForScreen('access.users', webRoutes)?.path).toBe('administration/users');
  });

  it('holds the contract limit', () => {
    expect(quickAccessLimit).toBe(preferenceLimits.quickAccess);
  });
});
