import type { ComponentType } from 'react';
import type { Crumb, MessageKey } from '@loomtiq/ui/shell';
import type { MenuResponse, ScopeAssignment } from '../session/menu';
import { trailingRoutes } from './floor-routes';
import { integrationRoutes } from './integration-routes';
import { movementRoutes } from './inventory-routes';
import { labellingRoutes } from './labelling-routes';
import { itemRoutes } from './master-data-routes';
import { overviewRoutes } from './overview-routes';
import { newExpectedReceiptRoute } from './purchasing-routes';
import { isMethodPageInUse } from './quality/capture-screens';
import { qualityRoutes } from './quality-routes';
import { gateOutRoutes, shippingRoutes } from './shipping-routes';

export interface WebRoute {
  path: string;
  /** Browser path for the nav link. Defaults to `path`. */
  href?: string;
  permission: string;
  /**
   * A landing page over several screens: shown when the user may open any of these, in place of
   * the `permission` check. `permission` still names a catalogue key, for the parity test. Quick
   * access leaves these pages out: that key belongs to one of the screens they gather.
   */
  anyOf?: readonly string[];
  /**
   * Rights the page's reads ask for, each with this exact action. Name `permission` again when its
   * action matters: on its own it passes with any action on the screen, such as `save` alone.
   */
  alsoNeeds?: readonly string[];
  /** Menu place. Omit for a framed screen that has no link of its own. */
  nav?: { group: string; link: string };
  title: { moduleKey: MessageKey; screenKey: MessageKey };
  /** Company and branch scope do not see this screen. The group stays if another link is allowed. */
  corporateOnly?: boolean;
  /** When set, other assignment levels do not see the nav link or the page. */
  visibleAssignments?: readonly ScopeAssignment['level'][];
  /** Crumb used when the route splat is `new`. */
  createCrumbKey?: MessageKey;
  /** Custom crumb for a record path; return null to stay on the screen crumb only. */
  crumb?: (splat: string) => Crumb | null;
  /** Parent route `path` when the URL does not nest under that parent's path. */
  parent?: string;
  /** The page draws its own `PageFrame`, so the shell does not draw a second heading. */
  ownsFrame?: boolean;
  /** The line under the page title, in the page frame the shell draws. */
  subtitleKey?: MessageKey;
  lazy: () => Promise<{ default: ComponentType }>;
}

export function routeHref(route: WebRoute): string {
  return route.href ?? route.path;
}

export function assignmentAllows(
  route: WebRoute,
  level: ScopeAssignment['level'] | null | undefined,
): boolean {
  if (route.corporateOnly && level !== 'corporate') {
    return false;
  }
  if (route.visibleAssignments && (!level || !route.visibleAssignments.includes(level))) {
    return false;
  }
  return true;
}

export function allows(menu: MenuResponse | null, permission: string): boolean {
  if (!menu) {
    return false;
  }
  const [moduleName, screen, action] = permission.split('.');
  if (!moduleName || !screen || !action) {
    return false;
  }
  return menu.menus.some(
    (grant) =>
      grant.module === moduleName && grant.menu === screen && grant.actions.includes(action),
  );
}

/**
 * A screen is in the menu when the user holds any action on it, not only view. The route's
 * permission names the screen; its action part is not checked here.
 */
export function allowsScreen(menu: MenuResponse | null, permission: string): boolean {
  if (!menu) {
    return false;
  }
  const [moduleName, screen] = permission.split('.');
  if (!moduleName || !screen) {
    return false;
  }
  return menu.menus.some(
    (grant) => grant.module === moduleName && grant.menu === screen && grant.actions.length > 0,
  );
}

/**
 * The route may be opened: its own screen, or for a landing page any screen it gathers, and
 * every right in `alsoNeeds`. A limits page also needs a loaded standard that uses its method.
 */
export function routeAllowed(menu: MenuResponse | null, route: WebRoute): boolean {
  const opensScreen = route.anyOf
    ? route.anyOf.some((permission) => allowsScreen(menu, permission))
    : allowsScreen(menu, route.permission);
  return (
    opensScreen &&
    isMethodPageInUse(route.path, menu?.scoringMethodsInUse) &&
    (route.alsoNeeds ?? []).every((permission) => allows(menu, permission))
  );
}

/** Eager registry. Page modules load only from `lazy`. */
export const webRoutes: readonly WebRoute[] = [
  ...overviewRoutes,
  {
    path: 'purchasing/gate',
    permission: 'gate.visit.view',
    nav: { group: 'purchasing', link: 'gate' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.gate',
    },
    ownsFrame: true,
    lazy: () => import('./gate/gate-page'),
  },
  ...gateOutRoutes,
  {
    path: 'purchasing/purchase-orders',
    permission: 'purchasing.purchase-order.view',
    nav: { group: 'purchasing', link: 'purchase-orders' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.orders',
    },
    lazy: () => import('./purchasing/purchase-orders-page'),
  },
  {
    path: 'purchasing/purchase-orders/*',
    href: 'purchasing/purchase-orders',
    permission: 'purchasing.purchase-order.view',
    parent: 'purchasing/purchase-orders',
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.orders',
    },
    ownsFrame: true,
    lazy: () => import('./purchasing/purchase-order-page'),
  },
  {
    path: 'purchasing/inbound',
    permission: 'purchasing.expected-receipt.view',
    nav: { group: 'purchasing', link: 'inbound' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.inbound',
    },
    ownsFrame: true,
    lazy: () => import('./purchasing/inbound-page'),
  },
  newExpectedReceiptRoute,
  {
    path: 'purchasing/receiving/*',
    href: 'purchasing/receiving',
    permission: 'purchasing.goods-receipt.save',
    parent: 'purchasing/inbound',
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.receipt',
    },
    ownsFrame: true,
    lazy: () => import('./purchasing/receiving-page'),
  },
  {
    path: 'purchasing/labels/*',
    href: 'purchasing/labels',
    permission: 'purchasing.expected-receipt.view',
    parent: 'purchasing/inbound',
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'purchasing.labels.title',
    },
    ownsFrame: true,
    lazy: () => import('./purchasing/package-labels-page'),
  },
  {
    path: 'purchasing/gate-pass/*',
    href: 'purchasing/gate-pass',
    permission: 'purchasing.expected-receipt.view',
    parent: 'purchasing/inbound',
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'purchasing.gatePass.title',
    },
    ownsFrame: true,
    lazy: () => import('./purchasing/gate-pass-page'),
  },
  {
    path: 'inventory/put-away',
    permission: 'inventory.put-away.save',
    nav: { group: 'purchasing', link: 'put-away' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.putAway',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/put-away-page'),
  },
  {
    path: 'quality/worklist',
    permission: 'quality.request.view',
    nav: { group: 'quality', link: 'worklist' },
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'nav.quality.inspections',
    },
    ownsFrame: true,
    lazy: () => import('./quality/worklist-page'),
  },
  ...qualityRoutes,
  {
    path: 'inventory/home',
    permission: 'inventory.stock.view',
    nav: { group: 'inventory', link: 'home' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.home',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/home-page'),
  },
  {
    path: 'inventory/stock',
    permission: 'inventory.stock.view',
    nav: { group: 'inventory', link: 'stock' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.stock',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/stock-page'),
  },
  {
    path: 'inventory/allocation',
    permission: 'inventory.material-request.view',
    nav: { group: 'inventory', link: 'allocation' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.allocation',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/allocation-board-page'),
  },
  {
    path: 'inventory/counts',
    permission: 'inventory.stock-count.view',
    nav: { group: 'inventory', link: 'counts' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.counts',
    },
    lazy: () => import('./inventory/stock-counts-page'),
  },
  {
    path: 'inventory/count/*',
    href: 'inventory/count',
    permission: 'inventory.stock-count.view',
    parent: 'inventory/counts',
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.count',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/stock-count-page'),
  },
  ...movementRoutes,
  ...shippingRoutes,
  {
    path: 'inventory/issue/*',
    href: 'inventory/issue',
    permission: 'inventory.issue-production.save',
    parent: 'inventory/allocation',
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.issue',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/issue-page'),
  },
  {
    path: 'inventory/material-requests/new',
    permission: 'inventory.material-request.save',
    nav: { group: 'inventory', link: 'raise-request' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.raiseRequest',
    },
    lazy: () => import('./inventory/raise-material-request-page'),
  },
  ...integrationRoutes,
  {
    path: 'master-data/organisation',
    permission: 'master-data.organisation.view',
    corporateOnly: true,
    nav: { group: 'master-data', link: 'organisation' },
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'nav.masterData.organisation',
    },
    lazy: () => import('./master-data/organisation-page'),
  },
  {
    path: 'master-data/organisation/companies/*',
    href: 'master-data/organisation/companies',
    permission: 'master-data.company.view',
    visibleAssignments: ['corporate', 'company'],
    createCrumbKey: 'company.new',
    nav: { group: 'master-data', link: 'companies' },
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'company.title',
    },
    lazy: () => import('./master-data/company-page'),
  },
  {
    path: 'master-data/organisation/branches/*',
    href: 'master-data/organisation/branches',
    permission: 'master-data.branch.view',
    createCrumbKey: 'branch.new',
    nav: { group: 'master-data', link: 'branches' },
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'branch.title',
    },
    lazy: () => import('./master-data/branch-page'),
  },
  ...itemRoutes,
  {
    path: 'workforce/employees/*',
    href: 'workforce/employees',
    permission: 'workforce.employee.view',
    nav: { group: 'workforce', link: 'employees' },
    title: {
      moduleKey: 'nav.workforce',
      screenKey: 'nav.workforce.employees',
    },
    lazy: () => import('./workforce/employee-page'),
  },
  {
    path: 'administration/overview',
    permission: 'access.users.view',
    anyOf: ['access.users.view', 'access.roles.view', 'access.policy.view', 'access.plan.view'],
    corporateOnly: true,
    nav: { group: 'administration', link: 'overview' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.overview',
    },
    lazy: () => import('./access/overview-page'),
  },
  {
    path: 'administration/users',
    permission: 'access.users.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'users' },
    title: { moduleKey: 'nav.administration', screenKey: 'nav.administration.users' },
    lazy: () => import('./access/users-page'),
  },
  {
    path: 'administration/supplier-invite',
    permission: 'access.supplier-users.save',
    nav: { group: 'administration', link: 'supplier-invite' },
    title: { moduleKey: 'nav.administration', screenKey: 'nav.administration.supplierInvite' },
    lazy: () => import('./access/supplier-invite-page'),
  },
  {
    path: 'administration/roles',
    permission: 'access.roles.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'roles' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.roles',
    },
    lazy: () => import('./access/roles-page'),
  },
  {
    path: 'administration/security',
    permission: 'access.policy.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'security' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.security',
    },
    ownsFrame: true,
    lazy: () => import('./access/policy-page'),
  },
  {
    path: 'administration/organisation/hierarchy',
    permission: 'master-data.org-unit.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'org-hierarchy' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.hierarchy',
    },
    lazy: () => import('./master-data/hierarchy-page'),
  },
  {
    path: 'administration/organisation/cost-centres',
    permission: 'master-data.cost-centre.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'cost-centres' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.costCentres',
    },
    lazy: () => import('./master-data/cost-centre-page'),
  },
  {
    path: 'administration/plan',
    permission: 'access.plan.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'plan' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.plan',
    },
    lazy: () => import('./access/plan-page'),
  },
  ...labellingRoutes,
  ...trailingRoutes,
];
