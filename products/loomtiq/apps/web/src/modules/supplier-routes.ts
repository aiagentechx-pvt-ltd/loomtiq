import type { MenuResponse } from '../session/menu';
import type { WebRoute } from './registry';

export const supplierPortalPermission = 'purchasing.supplier-portal.view';
const title: WebRoute['title'] = {
  moduleKey: 'purchasing.supplierPortal.crumb',
  screenKey: 'purchasing.supplierPortal.crumb',
};

// registry.ts is at its max-lines limit; the supplier portal's routes are one group of their own.
export const supplierRoutes: readonly WebRoute[] = [
  {
    path: 'purchasing/supplier',
    permission: supplierPortalPermission,
    nav: { group: 'supplier-portal', link: 'supplier' },
    title,
    lazy: () => import('./purchasing/supplier-home-page'),
  },
  {
    path: 'purchasing/supplier/orders/*',
    href: 'purchasing/supplier/orders',
    permission: supplierPortalPermission,
    parent: 'purchasing/supplier',
    title,
    ownsFrame: true,
    lazy: () => import('./purchasing/supplier-order-page'),
  },
  {
    path: 'purchasing/supplier/packing-list',
    permission: supplierPortalPermission,
    parent: 'purchasing/supplier',
    title,
    lazy: () => import('./purchasing/supplier-packing-list-page'),
  },
  {
    path: 'purchasing/supplier/gate-pass/*',
    href: 'purchasing/supplier/gate-pass',
    permission: supplierPortalPermission,
    parent: 'purchasing/supplier',
    title,
    ownsFrame: true,
    lazy: () => import('./purchasing/supplier-gate-pass-page'),
  },
];

const partyOnlyPaths: ReadonlySet<string> = new Set(supplierRoutes.map((route) => route.path));

/** A supplier route is for a menu with a party; a staff role that holds the key does not get it. */
export function partyRouteAllowed(menu: MenuResponse, route: WebRoute): boolean {
  return !partyOnlyPaths.has(route.path) || Boolean(menu.user.party);
}
