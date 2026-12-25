import { searchScreens, translate } from '@loomtiq/ui/shell';
import { webRoutes } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import { navigationFor } from './navigation';

function menu(
  level: 'corporate' | 'company' | 'branch' | 'unit',
  menus: MenuResponse['menus'],
): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: level === 'corporate' ? null : 'branch-a',
    assignment:
      level === 'corporate'
        ? { level }
        : level === 'company'
          ? { level, companyId: 'company-a' }
          : level === 'unit'
            ? { level, unitId: 'unit-south' }
            : { level, branchId: 'branch-a' },
    branches: ['branch-a'],
    menus,
    accessExpiresAt: null,
  };
}

const organisation = { module: 'master-data', menu: 'organisation', actions: ['view'] };
const branches = { module: 'master-data', menu: 'branch', actions: ['view'] };

describe('organisation navigation', () => {
  it('hides the organisation link from company and branch scope', () => {
    for (const level of ['company', 'branch'] as const) {
      const groups = navigationFor(menu(level, [organisation, branches]), webRoutes);
      const links = groups.flatMap((group) => group.links.map((link) => link.key));
      expect(links).toContain('branches');
      expect(links).not.toContain('organisation');
    }
  });

  it('drops the group when organisation is the only allowed link outside corporate', () => {
    expect(navigationFor(menu('branch', [organisation]), webRoutes)).toEqual([]);
  });

  it('shows the organisation link at corporate', () => {
    const groups = navigationFor(menu('corporate', [organisation]), webRoutes);
    expect(groups.flatMap((group) => group.links.map((link) => link.key))).toEqual([
      'organisation',
    ]);
  });

  it('shows companies at corporate and company scope, and hides them from a branch', () => {
    const company = { module: 'master-data', menu: 'company', actions: ['view'] };
    expect(
      navigationFor(menu('corporate', [organisation, company]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      ),
    ).toEqual(['organisation', 'companies']);
    const companyLinks = navigationFor(
      menu('company', [organisation, company, branches]),
      webRoutes,
    ).flatMap((group) => group.links.map((link) => link.key));
    expect(companyLinks).toContain('companies');
    expect(companyLinks).not.toContain('organisation');
    const branchLinks = navigationFor(
      menu('branch', [organisation, company, branches]),
      webRoutes,
    ).flatMap((group) => group.links.map((link) => link.key));
    expect(branchLinks).toContain('branches');
    expect(branchLinks).not.toContain('companies');
    expect(branchLinks).not.toContain('organisation');
  });

  it('shows the Administration overview to a corporate holder of any administration screen', () => {
    const policy = { module: 'access', menu: 'policy', actions: ['view'] };
    const links = (level: 'corporate' | 'company', menus: MenuResponse['menus']) =>
      navigationFor(menu(level, menus), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      );
    expect(links('corporate', [policy])).toEqual(['overview', 'security']);
    expect(links('corporate', [organisation])).not.toContain('overview');
    expect(links('company', [policy])).not.toContain('overview');
  });

  it('shows user and role admin only at corporate', () => {
    const users = { module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] };
    const roles = { module: 'access', menu: 'roles', actions: ['view', 'save', 'edit'] };
    expect(
      navigationFor(menu('corporate', [users, roles]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      ),
    ).toEqual(['overview', 'users', 'roles']);
    for (const level of ['company', 'branch'] as const) {
      const links = navigationFor(menu(level, [users, roles]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      );
      expect(links).not.toContain('users');
      expect(links).not.toContain('roles');
    }
  });

  it('shows Plan and usage under Administration to a corporate holder of access.plan.view only', () => {
    const plan = { module: 'access', menu: 'plan', actions: ['view'] };
    const groups = navigationFor(menu('corporate', [plan]), webRoutes);
    expect(groups.map((group) => group.key)).toEqual(['administration']);
    expect(groups[0]?.links.map((link) => link.key)).toEqual(['overview', 'plan']);
    for (const level of ['company', 'branch', 'unit'] as const) {
      const links = navigationFor(menu(level, [plan]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      );
      expect(links).not.toContain('plan');
    }
    const users = { module: 'access', menu: 'users', actions: ['view'] };
    expect(
      navigationFor(menu('corporate', [users]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      ),
    ).not.toContain('plan');
  });

  it('shows branches at corporate, company, and branch scope', () => {
    const branches = { module: 'master-data', menu: 'branch', actions: ['view'] };
    for (const level of ['corporate', 'company', 'branch'] as const) {
      const links = navigationFor(menu(level, [branches]), webRoutes).flatMap((group) =>
        group.links.map((link) => link.key),
      );
      expect(links).toContain('branches');
    }
  });

  it('shows a regional (unit) user branches and employees, and hides company and corporate screens', () => {
    const company = { module: 'master-data', menu: 'company', actions: ['view'] };
    const users = { module: 'access', menu: 'users', actions: ['view'] };
    const employees = { module: 'workforce', menu: 'employee', actions: ['view'] };
    const links = navigationFor(
      menu('unit', [organisation, company, branches, users, employees]),
      webRoutes,
    ).flatMap((group) => group.links.map((link) => link.key));
    expect(links).toContain('branches');
    expect(links).toContain('employees');
    expect(links).not.toContain('companies');
    expect(links).not.toContain('organisation');
    expect(links).not.toContain('users');
  });
});

describe('menu visibility by action', () => {
  const links = (grants: MenuResponse['menus']) =>
    navigationFor(menu('corporate', grants), webRoutes).flatMap((group) =>
      group.links.map((link) => link.key),
    );

  it('shows a screen when any single action is held, not only view', () => {
    for (const action of ['save', 'edit', 'cancel', 'approve', 'print', 'export']) {
      expect(links([{ module: 'master-data', menu: 'company', actions: [action] }])).toEqual([
        'companies',
      ]);
    }
  });

  it('hides a screen with no action ticked', () => {
    expect(links([{ module: 'master-data', menu: 'company', actions: [] }])).toEqual([]);
    expect(links([])).toEqual([]);
  });

  it('shows a module when any one of its screens is held and no other module', () => {
    const groups = navigationFor(
      menu('corporate', [{ module: 'access', menu: 'roles', actions: ['export'] }]),
      webRoutes,
    );
    expect(groups.map((group) => group.key)).toEqual(['administration']);
    // The overview gathers the module's screens, so it shows with any of them.
    expect(groups[0]?.links.map((link) => link.key)).toEqual(['overview', 'roles']);
  });

  it('does not let an action on one screen show another screen', () => {
    expect(links([{ module: 'access', menu: 'users', actions: ['edit'] }])).toEqual([
      'overview',
      'users',
    ]);
  });
});

describe('header search over the navigation', () => {
  it('finds the screens the menu grants and never one it does not', () => {
    const groups = navigationFor(
      menu('corporate', [{ module: 'access', menu: 'roles', actions: ['view'] }]),
      webRoutes,
    );
    const found = (query: string) =>
      searchScreens(groups, {}, query, (key) => translate(key)).map((match) => match.key);
    expect(found('roles')).toEqual(['roles']);
    expect(found('administration')).toEqual(['overview', 'roles']);
    expect(found('users')).toEqual([]);
  });
});

describe('limits pages by scoring method', () => {
  const pointLimits = { module: 'quality', menu: 'standard-limit', actions: ['view'] };
  const linksFor = (scoringMethodsInUse?: readonly string[]) =>
    navigationFor({ ...menu('corporate', [pointLimits]), scoringMethodsInUse }, webRoutes).flatMap(
      (group) => group.links.map((link) => link.key),
    );

  it('#1419 TC4 leaves the point limits page out when no loaded standard uses four_point', () => {
    expect(linksFor(['characteristic_limits'])).not.toContain('point-limits');
    expect(linksFor([])).not.toContain('point-limits');
  });

  it('#1419 TC4 shows the point limits page when a loaded standard uses four_point, or an older api names no methods', () => {
    expect(linksFor(['characteristic_limits', 'four_point'])).toContain('point-limits');
    expect(linksFor(undefined)).toContain('point-limits');
  });
});
